import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import pg from 'pg';

// Integration test for specs/forgot-password.md: the real app on a real database.

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

// Each run gets its own schema, so the test never touches real data.
const schema = `reset_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
const oldPassword = randomUUID();
const newPassword = randomUUID();
const DANA_ID = 1;
const INVALID_LINK = { error: 'Reset link is invalid or expired' };
const LOCK_WAIT_TIMEOUT_MS = 5000;
const LOCK_POLL_MS = 20;
let appServer: Server | undefined;
let db: pg.Pool;
let origin: string;

before(async () => {
  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  const options = url.searchParams.get('options');
  url.searchParams.set('options', `${options ?? ''} -csearch_path=${schema},public`.trim());
  process.env.DATABASE_URL = url.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';

  ({ db } = await import('../../lib/db.ts'));
  const { app } = await import('../../app.ts');

  for (const name of [
    '001_users.sql',
    '002_sessions.sql',
    '009_audit_log.sql',
    '012_password_resets.sql',
  ]) {
    await db.query(
      await readFile(new URL(`../../../../db/migrations/${name}`, import.meta.url), 'utf8'),
    );
  }

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/auth`;
});

beforeEach(async () => {
  await db.query('TRUNCATE users, sessions, password_resets, audit_log CASCADE');
  await db.query(
    `INSERT INTO users (id, username, password_hash, display_name, email, phone, role, status)
     SELECT id, username, crypt($1, gen_salt('bf')), username, 'user@example.test', '100', role, status
     FROM (VALUES (1, 'dana', 'customer', 'active'),
                  (2, 'omer', 'customer', 'locked'),
                  (3, 'admin', 'admin', 'active')) AS seed (id, username, role, status)`,
    [oldPassword],
  );
});

after(async () => {
  try {
    if (appServer) {
      await new Promise<void>((resolve, reject) => {
        appServer!.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await db?.end();
    await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await control.end();
    process.env.DATABASE_URL = databaseUrl;
  }
});

function post(path: string, body: unknown) {
  return fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function login(password: string) {
  return post('/login', { username: 'dana', password, portal: 'customer' });
}

// Asks for a link and reads the token from the server log, like a developer would.
async function requestToken(t: TestContext): Promise<string> {
  const log = t.mock.method(console, 'log', () => {});
  const response = await post('/forgot-password', { username: 'dana' });
  const line = String(log.mock.calls[0]?.arguments[0]);
  log.mock.restore();
  assert.equal(response.status, 200);
  const token = /http:\/\/127\.0\.0\.1\/reset-password\?token=([0-9a-f]{64})$/.exec(line)?.[1];
  assert.ok(token, 'the log has a reset link');
  return token;
}

// Resolves once another connection is waiting for a lock that `client` holds.
async function waitUntilBlocking(client: pg.PoolClient) {
  const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
  const deadline = Date.now() + LOCK_WAIT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const { rowCount } = await control.query(
      'SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))',
      [rows[0].pid],
    );
    if (rowCount) return;
    await setTimeout(LOCK_POLL_MS);
  }
  assert.fail('the reset never waited for the user row');
}

async function assertInvalidLink(token: unknown) {
  const response = await post('/reset-password', { token, newPassword });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), INVALID_LINK);
}

test('a reset changes the password, ends old sessions and works only once', async (t) => {
  const cookie = ((await login(oldPassword)).headers.get('set-cookie') ?? '').split(';')[0];
  const token = await requestToken(t);

  const { rows: resets } = await db.query('SELECT * FROM password_resets');
  assert.equal(resets.length, 1);
  assert.ok(!JSON.stringify(resets).includes(token), 'the plain token is not stored');

  assert.equal((await post('/reset-password', { token, newPassword })).status, 204);
  assert.equal((await fetch(`${origin}/me`, { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await login(oldPassword)).status, 401);
  assert.equal((await login(newPassword)).status, 200);
  await assertInvalidLink(token);

  const { rows: events } = await db.query(
    "SELECT actor_id, event FROM audit_log WHERE event LIKE 'password.%' ORDER BY id",
  );
  assert.deepEqual(events, [
    { actor_id: DANA_ID, event: 'password.reset_requested' },
    { actor_id: DANA_ID, event: 'password.reset' },
  ]);
});

test('unknown, locked and admin users get the same answer but no link', async (t) => {
  const log = t.mock.method(console, 'log', () => {});
  for (const username of ['nobody', 'omer', 'admin']) {
    const response = await post('/forgot-password', { username });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: { message: 'If the account exists, we sent a reset link' },
    });
  }
  assert.equal(log.mock.callCount(), 0);
  assert.equal((await db.query('SELECT 1 FROM password_resets')).rowCount, 0);
});

test('a missing username returns 400', async () => {
  const response = await post('/forgot-password', { username: ' ' });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Username is required' });
});

test('a new link replaces the old one', async (t) => {
  const firstToken = await requestToken(t);
  const secondToken = await requestToken(t);
  await assertInvalidLink(firstToken);
  assert.equal((await post('/reset-password', { token: secondToken, newPassword })).status, 204);
});

test('a link lasts 30 minutes, and missing, wrong and expired links fail', async (t) => {
  const token = await requestToken(t);
  const { rows } = await db.query<{ minutes: number }>(
    'SELECT extract(epoch FROM expires_at - created_at)::float / 60 AS minutes FROM password_resets',
  );
  assert.ok(Math.abs(rows[0].minutes - 30) < 1);

  await assertInvalidLink(undefined);
  await assertInvalidLink('wrong');
  await db.query("UPDATE password_resets SET expires_at = now() - interval '1 second'");
  await assertInvalidLink(token);
  assert.equal((await login(oldPassword)).status, 200);
});

test('a link stops working when the user is locked', async (t) => {
  const token = await requestToken(t);
  await db.query("UPDATE users SET status = 'locked' WHERE id = $1", [DANA_ID]);
  await assertInvalidLink(token);
});

test('a reset during a new link request waits for it instead of deadlocking', async (t) => {
  const token = await requestToken(t);
  const client = await control.connect();
  try {
    // Play the two steps of sendResetLink by hand, with the reset arriving in between.
    await client.query('BEGIN');
    await client.query(`SELECT id FROM "${schema}".users WHERE id = $1 FOR UPDATE`, [DANA_ID]);
    const reset = post('/reset-password', { token, newPassword });
    await waitUntilBlocking(client);
    await client.query(`DELETE FROM "${schema}".password_resets WHERE user_id = $1`, [DANA_ID]);
    await client.query('COMMIT');

    const response = await reset;
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), INVALID_LINK);
  } finally {
    // Does nothing after a COMMIT. After a failure it frees the lock.
    await client.query('ROLLBACK');
    client.release();
  }
  assert.equal((await login(oldPassword)).status, 200);
});

test('a bad new password returns 400 and keeps the link working', async (t) => {
  const token = await requestToken(t);
  for (const badPassword of [undefined, 'abc', 'a'.repeat(73)]) {
    const response = await post('/reset-password', { token, newPassword: badPassword });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Invalid new password' });
  }
  assert.equal((await post('/reset-password', { token, newPassword })).status, 204);
});
