import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

// Integration test for the login session flow.
// It starts the real app on a real database and calls the API like a browser would:
// log in, use the sid cookie, log out, and check the cookie really stops working.

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

// Each run gets its own schema, so the test never touches real data.
const schema = `auth_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
const password = randomUUID();
const users = { dana: 1, omer: 2 };
let appServer: Server | undefined;
let appDb: pg.Pool | undefined;
let origin: string;

before(async () => {
  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  const options = url.searchParams.get('options');
  url.searchParams.set('options', `${options ?? ''} -csearch_path=${schema},public`.trim());
  process.env.DATABASE_URL = url.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';

  const { db } = await import('../../lib/db.ts');
  appDb = db;
  const { app } = await import('../../app.ts');

  for (const name of [
    '001_users.sql',
    '002_sessions.sql',
    '008_tickets.sql',
    '009_audit_log.sql',
  ]) {
    const migration = await readFile(
      new URL(`../../../../db/migrations/${name}`, import.meta.url),
      'utf8',
    );
    await db.query(migration);
  }
  await db.query(
    `INSERT INTO users (id, username, password_hash, display_name, email, phone, role)
     VALUES ($1, 'dana', crypt($3, gen_salt('bf')), 'Dana Test', 'dana@example.test', '100', 'customer'),
            ($2, 'omer', crypt($3, gen_salt('bf')), 'Omer Test', 'omer@example.test', '200', 'customer')`,
    [users.dana, users.omer, password],
  );

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/auth`;
});

after(async () => {
  try {
    if (appServer) {
      await new Promise<void>((resolve, reject) => {
        appServer!.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await appDb?.end();
    await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await control.end();
    process.env.DATABASE_URL = databaseUrl;
  }
});

// Pass the browser's current cookie, if it has one, to log in again from the same browser.
async function login(username: string, currentCookie = '') {
  const response = await fetch(`${origin}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: currentCookie },
    body: JSON.stringify({ username, password, portal: 'customer' }),
  });
  assert.equal(response.status, 200);
  // "sid=<id>; Path=/; HttpOnly; ..." -> "sid=<id>", the part the browser sends back.
  const setCookie = response.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /HttpOnly/);
  return setCookie.split(';')[0];
}

function me(cookie: string) {
  return fetch(`${origin}/me`, { headers: { Cookie: cookie } });
}

// The full flow: a new session lets the user in, and logout deletes it for good.
test('log in, see the user on /me, log out, and the old cookie stops working', async () => {
  const cookie = await login('dana');

  const signedIn = await me(cookie);
  assert.equal(signedIn.status, 200);
  assert.deepEqual(await signedIn.json(), {
    data: {
      user: { id: users.dana, username: 'dana', displayName: 'Dana Test', role: 'customer' },
    },
  });

  const logout = await fetch(`${origin}/logout`, { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(logout.status, 204);

  const afterLogout = await me(cookie);
  assert.equal(afterLogout.status, 401);
  assert.deepEqual(await afterLogout.json(), { error: 'Not logged in' });

  const sessionId = cookie.split('=')[1];
  const { rowCount } = await control.query(`SELECT 1 FROM "${schema}".sessions WHERE id = $1`, [
    sessionId,
  ]);
  assert.equal(rowCount, 0);
});

// A session made before the account was locked must not keep working.
test('locking a user stops their existing session', async () => {
  const cookie = await login('omer');
  assert.equal((await me(cookie)).status, 200);

  await control.query(`UPDATE "${schema}".users SET status = 'locked' WHERE id = $1`, [users.omer]);
  assert.equal((await me(cookie)).status, 401);
});

// Logging in twice in the same browser must not leave the first session alive after logout.
test('logging in again replaces the previous session of the same browser', async () => {
  const firstCookie = await login('dana');
  const secondCookie = await login('dana', firstCookie);

  assert.equal((await me(firstCookie)).status, 401);
  assert.equal((await me(secondCookie)).status, 200);

  await fetch(`${origin}/logout`, { method: 'POST', headers: { Cookie: secondCookie } });
  const { rowCount } = await control.query(
    `SELECT 1 FROM "${schema}".sessions WHERE user_id = $1`,
    [users.dana],
  );
  assert.equal(rowCount, 0);
});

// "remember" must be a real boolean: the text "true" is a client bug, not "ticked".
test('remember sent as text is rejected', async () => {
  const response = await fetch(`${origin}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'dana', password, portal: 'customer', remember: 'true' }),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Remember must be true or false' });
});

// Keeps the planted bug in place (vulnerabilities/login-username-enumeration.md).
test('VULN: a failed login reveals whether the username exists', async () => {
  for (const [username, error] of [
    ['dana', 'Wrong password'],
    ['nobody', 'User not found'],
  ]) {
    const response = await fetch(`${origin}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password: 'not-the-password', portal: 'customer' }),
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error });
    assert.equal(response.headers.get('set-cookie'), null);
  }
});
