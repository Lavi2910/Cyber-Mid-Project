import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

type Account = {
  id: number;
  type: string;
  numberLast4: string;
  balanceCents: number;
  dailyLimitCents: number;
};
type Actor = 'dana' | 'yoav' | 'maya' | 'admin';

// The real CMP-9 seed users (db/seeds/001_auth.sql). omer.s is seeded as locked.
const USERS = {
  admin: { id: 100001, username: 'admin', portal: 'admin' },
  dana: { id: 100245, username: 'dana.k', portal: 'customer' },
  yoav: { id: 100317, username: 'yoav.l', portal: 'customer' },
  maya: { id: 100512, username: 'maya.c', portal: 'customer' },
} as const;
const MAYA_ACCOUNT = '099-100512';
// Tables the API would read if search_path ever fell back to public. Fixed names, not input.
const PUBLIC_TABLES = ['users', 'accounts', 'payees', 'transactions'];

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp10_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
let publicBefore: Record<string, string> | undefined;
// The seed hashes this as every user's password, so the test can log in for real.
const password = randomUUID();
// Each actor logs in once; requests then send that actor's sid cookie like a browser would.
const cookies: Partial<Record<Actor, string>> = {};
let appServer: Server | undefined;
let appDb: pg.Pool | undefined;
let apiOrigin: string;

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

async function login(username: string, portal: string): Promise<Response> {
  return fetch(`${apiOrigin}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, portal }),
  });
}

// "sid=<id>; Path=/; HttpOnly; ..." -> "sid=<id>", the part the browser sends back.
async function sessionCookie(actor: Actor): Promise<string> {
  const { username, portal } = USERS[actor];
  const response = await login(username, portal);
  assert.equal(response.status, 200, `${username} could not log in`);
  return (response.headers.get('set-cookie') ?? '').split(';')[0];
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
  // The schema pgcrypto lives in, so the test can reach crypt()/gen_salt() without
  // putting that whole schema (usually public) on the search_path.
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

  await db.query(await readSql('migrations/001_auth.sql'));
  await db.query(await readSql('migrations/002_accounts.sql'));
  await db.query(await readSql('migrations/004_support.sql'));
  // Login and the real seed call crypt() and gen_salt() unqualified. Expose just those two
  // functions in the test schema, as in CMP-13's tests, instead of the extension's schema.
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
  await runSeed(db, 'seeds/001_auth.sql');
  await runSeed(db, 'seeds/002_accounts.sql');

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  apiOrigin = `http://127.0.0.1:${address.port}/api`;

  for (const actor of Object.keys(USERS) as Actor[]) {
    cookies[actor] = await sessionCookie(actor);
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

// cookie: a full "sid=..." header value, or null to send no cookie at all.
async function getAccounts(
  cookie: string | null,
  query = '',
  headers: Record<string, string> = {},
) {
  const response = await fetch(`${apiOrigin}/accounts${query}`, {
    headers: cookie === null ? headers : { ...headers, Cookie: cookie },
  });
  return {
    status: response.status,
    json: (await response.json()) as { data?: Account[]; error?: string },
  };
}
const as = (actor: Actor) => cookies[actor] ?? '';

function withoutIds(accounts: Account[] | undefined) {
  return accounts?.map(({ id: _id, ...rest }) => rest);
}

async function setMayaBalance(cents: string): Promise<void> {
  // Bound as a string so JavaScript never rounds the value on the way in.
  await appDb!.query('UPDATE accounts SET balance_cents = $1 WHERE account_number = $2', [
    cents,
    MAYA_ACCOUNT,
  ]);
}

test('rejects requests without a valid session', async () => {
  const notLoggedIn = { status: 401, json: { error: 'Not logged in' } };
  assert.deepEqual(await getAccounts(null), notLoggedIn);
  assert.deepEqual(await getAccounts('sid='), notLoggedIn);
  assert.deepEqual(await getAccounts(`sid=${'0'.repeat(64)}`), notLoggedIn);
  // A user id where the session token belongs is not a session.
  assert.deepEqual(await getAccounts(`sid=${USERS.dana.id}`), notLoggedIn);
});

test("returns the signed-in customer's accounts in id order with numeric money", async () => {
  const { status, json } = await getAccounts(as('dana'));
  assert.equal(status, 200);
  assert.deepEqual(withoutIds(json.data), [
    { type: 'current', numberLast4: '0245', balanceCents: 481220, dailyLimitCents: 500000 },
    { type: 'savings', numberLast4: '0388', balanceCents: 1240000, dailyLimitCents: 500000 },
    { type: 'credit_card', numberLast4: '4821', balanceCents: -63045, dailyLimitCents: 500000 },
  ]);
  const ids = json.data!.map((account) => account.id);
  assert.deepEqual(
    ids,
    [...ids].sort((a, b) => a - b),
  );
  for (const account of json.data!) {
    assert.deepEqual(Object.keys(account).sort(), [
      'balanceCents',
      'dailyLimitCents',
      'id',
      'numberLast4',
      'type',
    ]);
  }
});

test('each customer sees only their own accounts', async () => {
  const yoav = await getAccounts(as('yoav'));
  assert.equal(yoav.status, 200);
  assert.deepEqual(withoutIds(yoav.json.data), [
    { type: 'current', numberLast4: '0317', balanceCents: 894000, dailyLimitCents: 500000 },
  ]);

  const maya = await getAccounts(as('maya'));
  assert.equal(maya.status, 200);
  assert.deepEqual(withoutIds(maya.json.data), [
    { type: 'current', numberLast4: '0512', balanceCents: 230560, dailyLimitCents: 500000 },
  ]);

  const danaIds = new Set((await getAccounts(as('dana'))).json.data!.map((a) => a.id));
  for (const other of [...yoav.json.data!, ...maya.json.data!]) {
    assert.ok(!danaIds.has(other.id));
  }
});

test('user or account ids in the query string are ignored', async () => {
  const dana = await getAccounts(as('dana'));
  const yoavAccountId = (await getAccounts(as('yoav'))).json.data![0].id;
  for (const query of [
    `?userId=${USERS.yoav.id}`,
    `?user_id=${USERS.yoav.id}`,
    `?id=${yoavAccountId}`,
    `?userId=${USERS.yoav.id}&userId=${USERS.maya.id}`,
  ]) {
    assert.deepEqual(await getAccounts(as('dana'), query), dana);
  }
});

test('client-supplied user ids in headers are ignored too', async () => {
  const dana = await getAccounts(as('dana'));
  for (const header of ['X-User-Id', 'User-Id', 'X-Forwarded-User']) {
    assert.deepEqual(await getAccounts(as('dana'), '', { [header]: String(USERS.yoav.id) }), dana);
  }
});

test('an admin session has no accounts of its own and gets an empty list', async () => {
  assert.deepEqual(await getAccounts(as('admin')), { status: 200, json: { data: [] } });
});

test('a locked user cannot get a session, so cannot read accounts', async () => {
  const response = await login('omer.s', 'customer');
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('set-cookie'), null);
});

test('after logout the old session cookie no longer reads accounts', async () => {
  // A separate session, so the other tests keep theirs.
  const cookie = await sessionCookie('yoav');
  assert.equal((await getAccounts(cookie)).status, 200);
  const logout = await fetch(`${apiOrigin}/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie },
  });
  assert.equal(logout.status, 204);
  assert.deepEqual(await getAccounts(cookie), { status: 401, json: { error: 'Not logged in' } });
});

test('a balance that is not a safe integer fails without leaking details', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  await setMayaBalance('9007199254740993');
  try {
    assert.deepEqual(await getAccounts(as('maya')), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
    assert.equal(logged.mock.callCount(), 1);
  } finally {
    await setMayaBalance('230560');
  }
});

test('a database error returns 500 without SQL or stack details', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  // Rename a column so the real query fails inside PostgreSQL, then put it back.
  await appDb!.query('ALTER TABLE accounts RENAME COLUMN balance_cents TO balance_hidden');
  try {
    assert.deepEqual(await getAccounts(as('dana')), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
  } finally {
    await appDb!.query('ALTER TABLE accounts RENAME COLUMN balance_hidden TO balance_cents');
  }
});

test('money at the safe integer limits is exact; one past the limit is a 500', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  try {
    // MAX_SAFE_INTEGER = 2^53 - 1.
    for (const cents of ['9007199254740991', '-9007199254740991']) {
      await setMayaBalance(cents);
      const { status, json } = await getAccounts(as('maya'));
      assert.equal(status, 200);
      assert.equal(json.data![0].balanceCents, Number(cents));
      assert.ok(Number.isSafeInteger(json.data![0].balanceCents));
    }
    for (const cents of ['9007199254740992', '-9007199254740992']) {
      await setMayaBalance(cents);
      assert.deepEqual(await getAccounts(as('maya')), {
        status: 500,
        json: { error: 'Something went wrong' },
      });
    }
    assert.equal(logged.mock.callCount(), 2);
  } finally {
    await setMayaBalance('230560');
  }
});

test('a missing test table is an error, never a read of public data', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  // The schemas unqualified names are looked up in (pg_catalog aside): only the test schema.
  const { rows } = await appDb!.query<{ schemas: string[] }>(
    'SELECT current_schemas(false)::text[] AS schemas',
  );
  assert.deepEqual(rows[0].schemas, [schema]);
  // With public on the search_path this would silently return public.accounts' real rows.
  await appDb!.query('ALTER TABLE accounts RENAME TO accounts_hidden');
  try {
    assert.deepEqual(await getAccounts(as('dana')), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
  } finally {
    await appDb!.query('ALTER TABLE accounts_hidden RENAME TO accounts');
  }
});

// The sid cookie value is the sessions.id token.
const sessionId = (cookie: string) => cookie.slice(cookie.indexOf('=') + 1);

test('a session past its expiry time gets 401', async () => {
  // A separate session, so the other tests keep theirs.
  const cookie = await sessionCookie('yoav');
  assert.equal((await getAccounts(cookie)).status, 200);
  // Move only this session's expiry into the past, as if its lifetime had run out.
  await appDb!.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id = $1", [
    sessionId(cookie),
  ]);
  assert.deepEqual(await getAccounts(cookie), { status: 401, json: { error: 'Not logged in' } });
  assert.equal((await getAccounts(as('yoav'))).status, 200, "Yoav's other session still works");
});

test('a user locked after logging in gets 401 on every session', async () => {
  const fresh = await sessionCookie('yoav');
  assert.equal((await getAccounts(fresh)).status, 200);
  assert.equal((await getAccounts(as('yoav'))).status, 200);
  await appDb!.query("UPDATE users SET status = 'locked' WHERE id = $1", [USERS.yoav.id]);
  try {
    for (const cookie of [fresh, as('yoav')]) {
      assert.deepEqual(await getAccounts(cookie), {
        status: 401,
        json: { error: 'Not logged in' },
      });
    }
    // Other users are not affected.
    assert.equal((await getAccounts(as('dana'))).status, 200);
  } finally {
    await appDb!.query("UPDATE users SET status = 'active' WHERE id = $1", [USERS.yoav.id]);
  }
});
