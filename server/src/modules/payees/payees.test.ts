import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

type Payee = { id: number; name: string; accountNumber: string };

// The real seed users (db/seeds/001_users.sql) that can log in. omer.s is seeded as locked.
const USERS = { admin: 100001, dana: 100245, yoav: 100317, maya: 100512 };
const LOGINS: Record<number, { username: string; portal: string }> = {
  [USERS.admin]: { username: 'admin', portal: 'admin' },
  [USERS.dana]: { username: 'dana.k', portal: 'customer' },
  [USERS.yoav]: { username: 'yoav.l', portal: 'customer' },
  [USERS.maya]: { username: 'maya.c', portal: 'customer' },
};
// Tables the API would read if search_path ever fell back to public. Fixed names, not input.
const PUBLIC_TABLES = ['users', 'accounts', 'payees', 'transactions'];

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp11_payees_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
let publicBefore: Record<string, string> | undefined;
// The seed hashes this as every user's password, so the test can log in for real.
const password = randomUUID();
// One real login session per user; actAs() picks whose sid cookie the next requests send.
const cookies = new Map<number, string>();
let currentCookie: string | null = null;
let appServer: Server | undefined;
let appDb: pg.Pool | undefined;
let apiOrigin: string;
let origin: string;

async function readSql(path: string): Promise<string> {
  return readFile(new URL(`../../../../db/${path}`, import.meta.url), 'utf8');
}

// Runs a seed the way server/src/scripts/migrate.ts does: the seed password is a
// transaction-local setting, so it never outlives the seed.
async function runSeed(db: pg.Pool, path: string): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.seed_user_password', $1, true)", [password]);
    await client.query(await readSql(path));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Logs in through POST /api/auth/login and returns "sid=<id>", the part a browser sends back.
async function sessionCookie(userId: number): Promise<string> {
  const response = await fetch(`${apiOrigin}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...LOGINS[userId], password }),
  });
  assert.equal(response.status, 200, `user ${userId} could not log in`);
  return (response.headers.get('set-cookie') ?? '').split(';')[0];
}

// Sends the user's real session cookie on the next requests; null sends no cookie at all.
function actAs(userId: number | null): void {
  currentCookie = userId === null ? null : (cookies.get(userId) ?? null);
}

// Row count and checksum of each existing public table, to prove the test never changes them.
async function publicSnapshot(): Promise<Record<string, string>> {
  const snapshot: Record<string, string> = {};
  for (const table of PUBLIC_TABLES) {
    const { rows } = await control.query<{ exists: boolean }>(
      'SELECT to_regclass($1) IS NOT NULL AS exists',
      [`public.${table}`],
    );
    if (!rows[0].exists) continue;
    const result = await control.query<{ summary: string }>(
      `SELECT count(*) || ':' || coalesce(md5(json_agg(t ORDER BY t.id)::text), '') AS summary
       FROM public.${table} AS t`,
    );
    snapshot[table] = result.rows[0].summary;
  }
  return snapshot;
}

before(async () => {
  publicBefore = await publicSnapshot();
  // The schema pgcrypto lives in, so login and the seed can reach crypt()/gen_salt()
  // without putting that whole schema (usually public) on the search_path.
  const { rows: extensions } = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace FROM pg_extension e
     JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto'`,
  );
  assert.ok(extensions[0], 'The test database needs pgcrypto (run npm run migrate first)');
  const pgcrypto = extensions[0].namespace;

  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  // Only the test schema: a missing table is an error, never a read of public's real data.
  url.searchParams.set('options', `-csearch_path=${schema}`);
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
    '005_payees.sql',
    '006_transactions.sql',
    '008_tickets.sql',
    '009_audit_log.sql',
  ]) {
    await db.query(await readSql(`migrations/${name}`));
  }
  // Login and the real seed call crypt() and gen_salt() unqualified. Expose just those two
  // functions in the test schema, as in the CMP-10 and CMP-13 tests.
  await db.query(`
    CREATE FUNCTION "${schema}".crypt(text, text) RETURNS text
    LANGUAGE SQL IMMUTABLE STRICT
    RETURN ${pgcrypto}.crypt($1, $2)
  `);
  await db.query(`
    CREATE FUNCTION "${schema}".gen_salt(text, integer) RETURNS text
    LANGUAGE SQL VOLATILE STRICT
    RETURN ${pgcrypto}.gen_salt($1, $2)
  `);
  for (const name of [
    '001_users.sql',
    '003_accounts.sql',
    '004_payees.sql',
    '005_transactions.sql',
  ]) {
    await runSeed(db, `seeds/${name}`);
  }

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  apiOrigin = `http://127.0.0.1:${address.port}/api`;
  origin = `${apiOrigin}/payees`;
  for (const userId of Object.values(USERS)) {
    cookies.set(userId, await sessionCookie(userId));
  }
});

after(async () => {
  try {
    if (appServer) {
      await new Promise<void>((resolve, reject) => {
        appServer!.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await appDb?.end();
    // The generated schema is dedicated to this test process.
    await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    const { rows } = await control.query<{ dropped: boolean }>(
      'SELECT to_regnamespace($1) IS NULL AS dropped',
      [schema],
    );
    assert.ok(rows[0].dropped, 'The temporary test schema was removed');
    assert.deepEqual(await publicSnapshot(), publicBefore, 'Public data is unchanged');
  } finally {
    await control.end();
    process.env.DATABASE_URL = databaseUrl;
  }
});

// cookie: overrides the actAs() session; null sends no cookie at all.
async function getPayees(
  query = '',
  headers: Record<string, string> = {},
  cookie: string | null = currentCookie,
) {
  const response = await fetch(origin + query, {
    headers: cookie === null ? headers : { ...headers, Cookie: cookie },
  });
  return {
    status: response.status,
    json: (await response.json()) as { data?: Payee[]; error?: string },
  };
}

test('rejects requests without a signed-in user', async () => {
  actAs(null);
  assert.deepEqual(await getPayees(), { status: 401, json: { error: 'Not logged in' } });
});

test("returns only the signed-in customer's payees, with only the public fields", async () => {
  actAs(USERS.dana);
  const { status, json } = await getPayees();
  assert.equal(status, 200);
  assert.deepEqual(
    json.data!.map(({ name, accountNumber }) => ({ name, accountNumber })),
    [
      { name: 'Yoav Levi', accountNumber: '099-100317' },
      { name: 'Maya Cohen', accountNumber: '099-100512' },
      { name: 'City Electric Co.', accountNumber: '010-109001' },
    ],
  );
  for (const payee of json.data!) {
    assert.deepEqual(Object.keys(payee).sort(), ['accountNumber', 'id', 'name']);
    assert.ok(Number.isSafeInteger(payee.id));
  }
  const ids = json.data!.map((payee) => payee.id);
  assert.deepEqual(
    ids,
    [...ids].sort((a, b) => a - b),
  );
});

test('users without payees get an empty list and never see other users’ payees', async () => {
  for (const userId of [USERS.yoav, USERS.admin]) {
    actAs(userId);
    assert.deepEqual(await getPayees(), { status: 200, json: { data: [] } });
  }

  // A payee added for Yoav is his alone.
  await appDb!.query(
    "INSERT INTO payees (user_id, name, account_number) VALUES ($1, 'Test Payee', '010-555555')",
    [USERS.yoav],
  );
  actAs(USERS.yoav);
  const yoav = await getPayees();
  assert.deepEqual(
    yoav.json.data!.map((payee) => payee.name),
    ['Test Payee'],
  );
  actAs(USERS.dana);
  assert.ok(!(await getPayees()).json.data!.some((payee) => payee.name === 'Test Payee'));
});

test('client-supplied user ids in the query string or headers are ignored', async () => {
  actAs(USERS.dana);
  const dana = await getPayees();
  for (const query of [`?userId=${USERS.yoav}`, `?user_id=${USERS.yoav}`]) {
    assert.deepEqual(await getPayees(query), dana);
  }
  for (const header of ['X-User-Id', 'User-Id']) {
    assert.deepEqual(await getPayees('', { [header]: String(USERS.yoav) }), dana);
  }
});

test('a database error returns 500 without SQL or stack details', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  // Rename a column so the real query fails inside PostgreSQL, then put it back.
  await appDb!.query('ALTER TABLE payees RENAME COLUMN name TO name_hidden');
  try {
    actAs(USERS.dana);
    assert.deepEqual(await getPayees(), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
  } finally {
    await appDb!.query('ALTER TABLE payees RENAME COLUMN name_hidden TO name');
  }
});

test('a missing, invalid, expired or locked-out session gets 401', async () => {
  for (const cookie of ['sid=', `sid=${'0'.repeat(64)}`, `sid=${USERS.dana}`]) {
    assert.deepEqual(await getPayees('', {}, cookie), {
      status: 401,
      json: { error: 'Not logged in' },
    });
  }

  // Expired: a fresh Dana session whose expiry is moved into the past.
  const expired = await sessionCookie(USERS.dana);
  assert.equal((await getPayees('', {}, expired)).status, 200);
  await appDb!.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id = $1", [
    expired.slice(expired.indexOf('=') + 1),
  ]);
  assert.deepEqual(await getPayees('', {}, expired), {
    status: 401,
    json: { error: 'Not logged in' },
  });

  // Locked after logging in: every one of the user's sessions stops working.
  const fresh = await sessionCookie(USERS.dana);
  await appDb!.query("UPDATE users SET status = 'locked' WHERE id = $1", [USERS.dana]);
  try {
    for (const cookie of [fresh, cookies.get(USERS.dana)!]) {
      assert.deepEqual(await getPayees('', {}, cookie), {
        status: 401,
        json: { error: 'Not logged in' },
      });
    }
  } finally {
    await appDb!.query("UPDATE users SET status = 'active' WHERE id = $1", [USERS.dana]);
  }
  assert.equal((await getPayees('', {}, cookies.get(USERS.dana)!)).status, 200);
});
