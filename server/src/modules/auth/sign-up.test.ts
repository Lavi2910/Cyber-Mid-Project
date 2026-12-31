import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

// Integration test for sign up (specs/sign-up.md): the real app on a real database.

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

// Each run gets its own schema, so the test never touches real data.
const schema = `sign_up_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
const password = randomUUID();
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
    '004_accounts.sql',
    '006_transactions.sql',
    '009_audit_log.sql',
  ]) {
    const migration = await readFile(
      new URL(`../../../../db/migrations/${name}`, import.meta.url),
      'utf8',
    );
    await db.query(migration);
  }
  // Start where the seed data ends, so new ids have 6 digits like in the real database.
  await db.query('ALTER TABLE users ALTER COLUMN id RESTART WITH 100689');

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api`;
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

function validBody(username: string): Record<string, unknown> {
  return {
    username,
    password,
    displayName: 'Noa Bar',
    email: 'noa@example.test',
    phone: '+972 50-555-0100',
  };
}

function post(path: string, body: unknown, cookie = '') {
  return fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify(body),
  });
}

function get(path: string, cookie: string) {
  return fetch(`${origin}${path}`, { headers: { Cookie: cookie } });
}

// "sid=<id>; Path=/; ..." -> "sid=<id>", the part the browser sends back.
function sidCookie(response: Response): string {
  return (response.headers.get('set-cookie') ?? '').split(';')[0];
}

async function countRows(table: 'users' | 'accounts' | 'sessions'): Promise<number> {
  const { rows } = await control.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM "${schema}".${table}`,
  );
  return rows[0].count;
}

test('sign up logs the new customer in and opens one empty current account', async () => {
  const response = await post('/auth/signup', {
    ...validBody('  noa.b  '),
    displayName: '  Noa Bar  ',
  });
  assert.equal(response.status, 201);
  const setCookie = response.headers.get('set-cookie') ?? '';
  assert.match(setCookie, /^sid=/);
  assert.match(setCookie, /HttpOnly/);
  // Like a login without "Keep me logged in": the cookie has no end date.
  assert.doesNotMatch(setCookie, /Max-Age|Expires/);

  const body = (await response.json()) as { data: { user: { id: number } } };
  const { id } = body.data.user;
  assert.deepEqual(body, {
    data: { user: { id, username: 'noa.b', displayName: 'Noa Bar', role: 'customer' } },
  });

  const cookie = sidCookie(response);
  const me = await get('/auth/me', cookie);
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), body);
  assert.equal((await get('/accounts', cookie)).status, 200);

  const { rows: accounts } = await control.query(
    `SELECT type, account_number, number_last4, balance_cents, daily_limit_cents
     FROM "${schema}".accounts WHERE user_id = $1`,
    [id],
  );
  assert.deepEqual(accounts, [
    {
      type: 'current',
      account_number: `099-${id}`,
      number_last4: String(id).slice(-4),
      balance_cents: '0',
      daily_limit_cents: '500000',
    },
  ]);

  const { rows: users } = await control.query(
    `SELECT password_hash, email, phone, status FROM "${schema}".users WHERE id = $1`,
    [id],
  );
  assert.match(users[0].password_hash, /^\$2a\$10\$/);
  assert.equal(users[0].email, 'noa@example.test');
  assert.equal(users[0].phone, '+972 50-555-0100');
  assert.equal(users[0].status, 'active');

  const { rows: events } = await control.query(
    `SELECT event FROM "${schema}".audit_log WHERE actor_id = $1`,
    [id],
  );
  assert.deepEqual(events, [{ event: 'user.created' }]);
});

test('the new customer can log out and log in again', async () => {
  const cookie = sidCookie(await post('/auth/signup', validBody('again')));
  assert.equal((await post('/auth/logout', {}, cookie)).status, 204);
  assert.equal((await get('/auth/me', cookie)).status, 401);

  const login = await post('/auth/login', { username: 'again', password, portal: 'customer' });
  assert.equal(login.status, 200);
});

test('sign up replaces the previous session of the same browser', async () => {
  const firstCookie = sidCookie(await post('/auth/signup', validBody('first')));
  const second = await post('/auth/signup', validBody('second'), firstCookie);
  assert.equal(second.status, 201);
  assert.equal((await get('/auth/me', firstCookie)).status, 401);
});

test('a taken username returns 409 and creates nothing', async () => {
  assert.equal((await post('/auth/signup', validBody('taken'))).status, 201);
  const before = [await countRows('users'), await countRows('accounts')];

  const response = await post('/auth/signup', validBody('taken'));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { error: 'Username is already taken' });
  assert.equal(response.headers.get('set-cookie'), null);
  assert.deepEqual([await countRows('users'), await countRows('accounts')], before);
});

test('two sign ups for one username at the same time create one user', async () => {
  const responses = await Promise.all([
    post('/auth/signup', validBody('race')),
    post('/auth/signup', validBody('race')),
  ]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
});

test('a missing or bad field returns 400 and creates nothing', async () => {
  const before = await countRows('users');
  const badValues: Record<string, unknown[]> = {
    username: [undefined, null, 7, '', 'ab', 'a'.repeat(31), 'Noa.B', 'noa b', 'נועה', 'noa\n1'],
    password: [undefined, 1234, '', '    ', 'abc', 'a'.repeat(73), 'abcd\0'],
    displayName: [undefined, ' ', 'a'.repeat(101), 'Noa\nBar'],
    email: [undefined, '', 'noa', 'noa@example', 'a b@example.test'],
    phone: [undefined, '', 'call me', '1'.repeat(33)],
  };
  for (const [field, values] of Object.entries(badValues)) {
    for (const value of values) {
      const response = await post('/auth/signup', { ...validBody('bad.field'), [field]: value });
      assert.equal(response.status, 400, `${field}: ${JSON.stringify(value)}`);
      assert.deepEqual(await response.json(), { error: `Invalid ${field}` });
    }
  }
  assert.equal((await post('/auth/signup', [])).status, 400);
  assert.equal(await countRows('users'), before);
});

test('role and status in the request are ignored', async () => {
  const response = await post('/auth/signup', {
    ...validBody('sneaky'),
    role: 'admin',
    status: 'locked',
  });
  assert.equal(response.status, 201);
  const { rows } = await control.query(
    `SELECT role, status FROM "${schema}".users WHERE username = 'sneaky'`,
  );
  assert.deepEqual(rows, [{ role: 'customer', status: 'active' }]);
});

test('if the account cannot be created, no user is left behind', async (t) => {
  // The central error handler logs the expected failure.
  t.mock.method(console, 'error', () => {});
  await control.query(
    `ALTER TABLE "${schema}".accounts ADD CONSTRAINT no_new_accounts CHECK (false) NOT VALID`,
  );
  try {
    const before = [await countRows('users'), await countRows('sessions')];
    const response = await post('/auth/signup', validBody('unlucky'));
    assert.equal(response.status, 500);
    assert.deepEqual([await countRows('users'), await countRows('sessions')], before);
  } finally {
    await control.query(`ALTER TABLE "${schema}".accounts DROP CONSTRAINT no_new_accounts`);
  }
});
