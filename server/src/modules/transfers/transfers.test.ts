import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import type { TestContext } from 'node:test';
import pg from 'pg';

type TransferResponse = { data?: { ref: string; balanceAfterCents: number }; error?: string };
type Row = {
  account_number: string;
  ref: string;
  description: string;
  category: string;
  amount_cents: string;
  balance_after_cents: string;
};

// The real seed users (db/seeds/001_users.sql), plus one test-only customer. omer.s is seeded
// as locked, so he cannot log in.
const USERS = {
  admin: 100001,
  dana: 100245,
  yoav: 100317,
  maya: 100512,
  omer: 100688,
  tester: 100900,
};
const LOGINS: Record<number, { username: string; portal: string }> = {
  [USERS.admin]: { username: 'admin', portal: 'admin' },
  [USERS.dana]: { username: 'dana.k', portal: 'customer' },
  [USERS.yoav]: { username: 'yoav.l', portal: 'customer' },
  [USERS.maya]: { username: 'maya.c', portal: 'customer' },
  [USERS.tester]: { username: 'tester', portal: 'customer' },
};
// Tables the API would read if search_path ever fell back to public. Fixed names, not input.
const PUBLIC_TABLES = [
  'users',
  'accounts',
  'payees',
  'transactions',
  'transfer_reference_counters',
];

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp11_transfers_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
let publicBefore: Record<string, string> | undefined;
// The seed hashes this as every user's password, so the test can log in for real.
const password = randomUUID();
// One real login session per user; actAs() picks whose sid cookie the next requests send.
const cookies = new Map<number, string>();
let currentCookie: string | null = null;
let appServer: Server | undefined;
let appDb: pg.Pool;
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
    '010_transfer_reference_counter.sql',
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
  // Test-only customer with test-only accounts, so tests can set balances and limits freely.
  await db.query(
    `INSERT INTO users (id, username, password_hash, display_name, email, phone, role)
     VALUES ($1, 'tester', crypt($2, gen_salt('bf', 10)), 'Test Customer',
             'tester@example.test', '100', 'customer')`,
    [USERS.tester, password],
  );

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  apiOrigin = `http://127.0.0.1:${address.port}/api`;
  origin = `${apiOrigin}/transfers`;
  for (const userId of Object.keys(LOGINS).map(Number)) {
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

// Sends a transfer. A string body is sent as-is, to test bodies that are not objects.
// cookie: overrides the actAs() session; null sends no cookie at all.
async function transfer(body: unknown, cookie: string | null = currentCookie) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cookie !== null) headers.Cookie = cookie;
  const response = await fetch(origin, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json()) as TransferResponse };
}

// GET on another API (accounts, transactions) with a user's real session.
async function getAs<T>(userId: number, path: string) {
  const response = await fetch(apiOrigin + path, {
    headers: { Cookie: cookies.get(userId) ?? '' },
  });
  return { status: response.status, json: (await response.json()) as { data?: T; error?: string } };
}

async function accountId(accountNumber: string): Promise<number> {
  const { rows } = await appDb.query<{ id: number }>(
    'SELECT id FROM accounts WHERE account_number = $1',
    [accountNumber],
  );
  assert.equal(rows.length, 1, `no account ${accountNumber}`);
  return rows[0].id;
}

async function balance(accountNumber: string): Promise<bigint> {
  const { rows } = await appDb.query<{ balance_cents: string }>(
    'SELECT balance_cents FROM accounts WHERE account_number = $1',
    [accountNumber],
  );
  return BigInt(rows[0].balance_cents);
}

async function rowsWithRef(ref: string): Promise<Row[]> {
  const { rows } = await appDb.query<Row>(
    `SELECT accounts.account_number, ref, description, category, amount_cents,
            balance_after_cents
     FROM transactions JOIN accounts ON accounts.id = transactions.account_id
     WHERE ref = $1
     ORDER BY amount_cents`,
    [ref],
  );
  return rows;
}

// A refused transfer must leave balances, history and the reference counter alone.
async function snapshot() {
  const { rows: balances } = await appDb.query(
    'SELECT id, balance_cents FROM accounts ORDER BY id',
  );
  const { rows: history } = await appDb.query('SELECT count(*)::int AS count FROM transactions');
  const {
    rows: [counter],
  } = await appDb.query<{ last_value: number }>(
    'SELECT last_value FROM transfer_reference_counters',
  );
  return { balances, rows: history[0].count as number, lastRefNumber: counter.last_value };
}

async function insertHistoryRef(accountId: number, ref: string): Promise<number> {
  const { rows } = await appDb.query<{ id: number }>(
    `INSERT INTO transactions (account_id, ref, description, amount_cents, balance_after_cents)
     VALUES ($1, $2, 'Existing reference', 1, 1) RETURNING id`,
    [accountId, ref],
  );
  return rows[0].id;
}

// Test-only account for a test-only customer, so tests can set balances and limits freely.
// A balance past Number.MAX_SAFE_INTEGER is given as a string, so it is stored exactly.
async function createAccount(
  accountNumber: string,
  balanceCents: number | string,
  dailyLimitCents: number,
): Promise<number> {
  const { rows } = await appDb.query<{ id: number }>(
    `INSERT INTO accounts (user_id, type, account_number, number_last4, balance_cents,
                           daily_limit_cents)
     VALUES ($1, 'current', $2, right($2, 4), $3, $4)
     RETURNING id`,
    [USERS.tester, accountNumber, balanceCents, dailyLimitCents],
  );
  return rows[0].id;
}

// Observe successful audit inserts while still executing them against the fixture database.
function watchAudit(t: TestContext) {
  const query = appDb.query.bind(appDb);
  const entries: Array<{ actorId: number | null; event: string }> = [];
  t.mock.method(appDb, 'query', async (text: string, values?: unknown[]) => {
    const result = await query(text, values);
    if (text.startsWith('INSERT INTO audit_log') && values) {
      entries.push({ actorId: values[0] as number | null, event: values[1] as string });
    }
    return result;
  });
  return () => entries.filter((entry) => entry.event === 'transfer.created');
}

// Holds a row lock on an account so that requests sent meanwhile all queue behind it and
// really run at the same time. Call the returned function to let them go.
async function holdLock(id: number): Promise<() => Promise<void>> {
  const client = await appDb.connect();
  await client.query('BEGIN');
  await client.query('SELECT id FROM accounts WHERE id = $1 FOR UPDATE', [id]);
  return async () => {
    await client.query('COMMIT');
    client.release();
  };
}

test('rejects requests without a signed-in user, changing nothing', async (t) => {
  const audited = watchAudit(t);
  actAs(null);
  const before = await snapshot();
  const response = await transfer({
    fromAccountId: await accountId('099-100245'),
    toAccountNumber: '099-100317',
    amountCents: 100,
  });
  assert.deepEqual(response, { status: 401, json: { error: 'Not logged in' } });
  assert.deepEqual(await snapshot(), before);
  assert.equal(audited().length, 0);
});

test('allocates one sequential reference per transfer, not per history row', async () => {
  actAs(USERS.tester);
  const fromAccountId = await createAccount('099-900012', 1000, 1000);
  await createAccount('099-900013', 0, 1000);
  for (const [toAccountNumber, ref, rowCount] of [
    ['099-900013', 'TX-000001', 2],
    ['010-123456', 'TX-000002', 1],
    ['099-900013', 'TX-000003', 2],
  ] as const) {
    const response = await transfer({ fromAccountId, toAccountNumber, amountCents: 1 });
    assert.equal(response.status, 201);
    assert.equal(response.json.data!.ref, ref);
    assert.equal((await rowsWithRef(ref)).length, rowCount);
  }
});

test('skips occupied references globally without changing their history rows', async () => {
  actAs(USERS.tester);
  const fromAccountId = await accountId('099-900012');
  const otherAccountId = await accountId('099-100245');
  const existing = [
    { id: await insertHistoryRef(otherAccountId, 'TX-000004'), ref: 'TX-000004' },
    { id: await insertHistoryRef(otherAccountId, 'TX-000005'), ref: 'TX-000005' },
  ];
  const response = await transfer({ fromAccountId, toAccountNumber: '010-123456', amountCents: 1 });
  assert.equal(response.status, 201);
  assert.equal(response.json.data!.ref, 'TX-000006');
  const { rows } = await appDb.query(
    'SELECT id, ref FROM transactions WHERE ref = ANY($1) ORDER BY id',
    [existing.map((row) => row.ref)],
  );
  assert.deepEqual(rows, existing);
});

test('rejects every invalid field with its 400 message and changes nothing', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.dana);
  const from = await accountId('099-100245');
  const valid = { fromAccountId: from, toAccountNumber: '099-100317', amountCents: 100 };
  const before = await snapshot();

  const cases: [unknown, string][] = [
    // The shared JSON parser (strict mode) refuses bodies that are not an object or array.
    ['not json', 'Invalid JSON'],
    ['"text"', 'Invalid JSON'],
    ['null', 'Invalid JSON'],
    ['[]', 'Invalid transfer'],
    ['[{"amountCents":100}]', 'Invalid transfer'],
    [{ ...valid, fromAccountId: undefined }, 'Invalid source account'],
    [{ ...valid, fromAccountId: String(from) }, 'Invalid source account'],
    [{ ...valid, fromAccountId: 0 }, 'Invalid source account'],
    [{ ...valid, fromAccountId: -1 }, 'Invalid source account'],
    [{ ...valid, fromAccountId: 1.5 }, 'Invalid source account'],
    [{ ...valid, fromAccountId: 2_147_483_648 }, 'Invalid source account'],
    [{ ...valid, toAccountNumber: undefined }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: 99100317 }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '100317' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '099100317' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '99-100317' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '099-10031' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '099-1003170' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '099-10031a' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: '099-١٠٠٣١٧' }, 'Invalid account number'],
    [{ ...valid, toAccountNumber: "099-100317' OR '1'='1" }, 'Invalid account number'],
    [{ ...valid, amountCents: undefined }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: 0 }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: -100 }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: 10.5 }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: 0.01 }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: '100' }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: 2 ** 53 }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, amountCents: 1e300 }, 'Amount must be a positive whole number of cents'],
    [{ ...valid, description: null }, 'Invalid description'],
    [{ ...valid, description: 42 }, 'Invalid description'],
    [{ ...valid, description: ['x'] }, 'Invalid description'],
    [{ ...valid, description: 'x'.repeat(141) }, 'Invalid description'],
    [{ ...valid, description: 'line\nbreak' }, 'Invalid description'],
    [{ ...valid, description: 'nul\u0000' }, 'Invalid description'],
  ];
  for (const [body, error] of cases) {
    const response = await transfer(body);
    assert.deepEqual(response, { status: 400, json: { error } }, JSON.stringify(body));
  }
  // An unsafe amount written directly as JSON text is rejected too, not rounded.
  const unsafeText = `{"fromAccountId":${from},"toAccountNumber":"099-100317","amountCents":9007199254740993}`;
  assert.equal((await transfer(unsafeText)).status, 400);

  assert.deepEqual(await snapshot(), before);
  assert.equal(audited().length, 0);
});

test('refuses other users’ and missing accounts, same account, unknown destinations, low balance', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.dana);
  const danaCurrent = await accountId('099-100245');
  const yoavCurrent = await accountId('099-100317');
  const before = await snapshot();

  const cases: [object, number, string][] = [
    // Yoav's account as the source: the same 404 as an account that does not exist.
    [
      { fromAccountId: yoavCurrent, toAccountNumber: '099-100245', amountCents: 100 },
      404,
      'Account not found',
    ],
    [
      { fromAccountId: yoavCurrent, toAccountNumber: '099-100317', amountCents: 100 },
      404,
      'Account not found',
    ],
    [
      { fromAccountId: 999_999, toAccountNumber: '099-100317', amountCents: 100 },
      404,
      'Account not found',
    ],
    [
      { fromAccountId: danaCurrent, toAccountNumber: '099-100245', amountCents: 100 },
      400,
      'Cannot transfer to the same account',
    ],
    [
      { fromAccountId: danaCurrent, toAccountNumber: ' 099-100245 ', amountCents: 100 },
      400,
      'Cannot transfer to the same account',
    ],
    [
      { fromAccountId: danaCurrent, toAccountNumber: '099-999999', amountCents: 100 },
      400,
      'Account not found',
    ],
    [
      { fromAccountId: danaCurrent, toAccountNumber: '099-100317', amountCents: 481221 },
      400,
      'Insufficient funds',
    ],
    // The credit card already has a negative balance: no overdraft.
    [
      {
        fromAccountId: await accountId('099-104821'),
        toAccountNumber: '099-100317',
        amountCents: 1,
      },
      400,
      'Insufficient funds',
    ],
  ];
  for (const [body, status, error] of cases) {
    assert.deepEqual(await transfer(body), { status, json: { error } }, JSON.stringify(body));
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal(audited().length, 0);
});

test('the daily limit counts only today’s money out (UTC day) and allows exactly reaching it', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.tester);
  const id = await createAccount('099-900001', 1_000_000, 10_000);
  // Today (UTC): 1,000 out at the very first instant, 3,000 out now, and 5,000 in
  // (incoming money does not give back limit). Not today: 50,000 out one second before today
  // began, and 40,000 out at the first instant of tomorrow (the day's upper bound).
  await appDb.query(
    `INSERT INTO transactions (account_id, ref, description, amount_cents, balance_after_cents, created_at)
     VALUES ($1, 'TX-T0', 'Start of today', -1000, 0, date_trunc('day', now(), 'UTC')),
            ($1, 'TX-T1', 'Earlier today', -3000, 0, now()),
            ($1, 'TX-T2', 'Incoming today', 5000, 0, now()),
            ($1, 'TX-T3', 'Yesterday', -50000, 0, date_trunc('day', now(), 'UTC') - interval '1 second'),
            ($1, 'TX-T4', 'Tomorrow', -40000, 0, date_trunc('day', now(), 'UTC') + interval '24 hours')`,
    [id],
  );
  const send = (amountCents: number) =>
    transfer({ fromAccountId: id, toAccountNumber: '010-123456', amountCents });

  const before = await snapshot();
  assert.deepEqual(await send(6001), { status: 400, json: { error: 'Daily limit exceeded' } });
  assert.deepEqual(await snapshot(), before);
  const exact = await send(6000);
  assert.equal(exact.status, 201);
  assert.equal(exact.json.data!.balanceAfterCents, 994_000);
  assert.deepEqual(await send(1), { status: 400, json: { error: 'Daily limit exceeded' } });
  assert.equal(await balance('099-900001'), 994_000n);
  assert.equal(audited().length, 1);
});

test('internal transfer between the caller’s own accounts moves money and writes both rows', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.dana);
  const currentBefore = await balance('099-100245');
  const savingsBefore = await balance('099-100388');

  const response = await transfer({
    fromAccountId: await accountId('099-100245'),
    toAccountNumber: '099-100388',
    amountCents: 2500,
    description: '  Savings top-up  ',
  });
  assert.equal(response.status, 201);
  const { ref, balanceAfterCents } = response.json.data!;
  assert.deepEqual(Object.keys(response.json.data!).sort(), ['balanceAfterCents', 'ref']);

  assert.equal(await balance('099-100245'), currentBefore - 2500n);
  assert.equal(await balance('099-100388'), savingsBefore + 2500n);
  assert.equal(BigInt(balanceAfterCents), currentBefore - 2500n);
  assert.deepEqual(await rowsWithRef(ref), [
    {
      account_number: '099-100245',
      ref,
      description: 'Savings top-up',
      category: 'Transfer',
      amount_cents: '-2500',
      balance_after_cents: String(currentBefore - 2500n),
    },
    {
      account_number: '099-100388',
      ref,
      description: 'Savings top-up',
      category: 'Transfer',
      amount_cents: '2500',
      balance_after_cents: String(savingsBefore + 2500n),
    },
  ]);
  assert.deepEqual(audited(), [{ actorId: USERS.dana, event: 'transfer.created' }]);
});

test('internal transfer to another customer credits their account', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.dana);
  const danaBefore = await balance('099-100245');
  const yoavBefore = await balance('099-100317');

  const response = await transfer({
    fromAccountId: await accountId('099-100245'),
    toAccountNumber: '099-100317',
    amountCents: 1000,
  });
  assert.equal(response.status, 201);
  const rows = await rowsWithRef(response.json.data!.ref);
  assert.deepEqual(
    rows.map((row) => [
      row.account_number,
      row.amount_cents,
      row.balance_after_cents,
      row.description,
    ]),
    [
      ['099-100245', '-1000', String(danaBefore - 1000n), 'Transfer'],
      ['099-100317', '1000', String(yoavBefore + 1000n), 'Transfer'],
    ],
  );
  assert.equal(await balance('099-100317'), yoavBefore + 1000n);
  assert.equal(audited().length, 1);
});

test('external transfer only debits the source and writes one row', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.dana);
  const before = await snapshot();
  const danaBefore = await balance('099-100245');

  const response = await transfer({
    fromAccountId: await accountId('099-100245'),
    toAccountNumber: '010-109001',
    amountCents: 11275,
    description: 'Electricity',
  });
  assert.equal(response.status, 201);
  assert.equal(response.json.data!.balanceAfterCents, Number(danaBefore - 11275n));
  const rows = await rowsWithRef(response.json.data!.ref);
  assert.deepEqual(
    rows.map((row) => [row.account_number, row.amount_cents, row.balance_after_cents]),
    [['099-100245', '-11275', String(danaBefore - 11275n)]],
  );
  // Only Dana's current account changed, and exactly one row was added.
  const after = await snapshot();
  const changed = after.balances.filter(
    (account, i) => account.balance_cents !== before.balances[i].balance_cents,
  );
  assert.equal(changed.length, 1);
  assert.equal(after.rows, before.rows + 1);
  assert.equal(audited().length, 1);
});

test('a missing, empty or blank description becomes "Transfer"', async () => {
  actAs(USERS.dana);
  const from = await accountId('099-100245');
  for (const description of [undefined, '', '   ']) {
    const response = await transfer({
      fromAccountId: from,
      toAccountNumber: '010-109001',
      amountCents: 1,
      description,
    });
    assert.equal(response.status, 201, JSON.stringify(description));
    const rows = await rowsWithRef(response.json.data!.ref);
    assert.deepEqual(
      rows.map((row) => row.description),
      ['Transfer'],
    );
  }
});

test('rows get the time the locks were taken, not the time the transaction began', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.tester);
  const a = await createAccount('099-900006', 100_000, 1_000_000);
  await createAccount('099-900007', 0, 1_000_000);
  const release = await holdLock(a);
  const pending = transfer({ fromAccountId: a, toAccountNumber: '099-900007', amountCents: 100 });
  // The transfer's transaction has begun and is waiting for the lock.
  await new Promise((resolve) => setTimeout(resolve, 1000));
  const {
    rows: [{ released_at: releasedAt }],
  } = await appDb.query<{ released_at: string }>('SELECT clock_timestamp()::text AS released_at');
  await release();
  const response = await pending;
  assert.equal(response.status, 201);

  // Both rows share one created_at, taken after the wait. That same time picks the daily
  // limit's UTC day, so a wait across midnight uses the new day for both.
  const { rows } = await appDb.query<{ times: number; after_release: boolean }>(
    `SELECT count(DISTINCT created_at)::int AS times,
            bool_and(created_at >= $2::timestamptz) AS after_release
     FROM transactions WHERE ref = $1`,
    [response.json.data!.ref, releasedAt],
  );
  assert.deepEqual(rows, [{ times: 1, after_release: true }]);
  assert.equal(audited().length, 1);
});

test('a balance outside the safe integer range rolls the whole transfer back', async (t) => {
  const audited = watchAudit(t);
  t.mock.method(console, 'error', () => undefined);
  actAs(USERS.tester);
  // The destination would go past Number.MAX_SAFE_INTEGER after its credit (the last write).
  const source = await createAccount('099-900008', 1_000, 1_000_000);
  await createAccount('099-900009', Number.MAX_SAFE_INTEGER - 1, 1_000_000);
  // A source whose balance is already past it stays unsafe after its debit.
  const bigSource = await createAccount('099-900010', '9007199254741000', 1_000_000);

  const before = await snapshot();
  const cases = [
    { fromAccountId: source, toAccountNumber: '099-900009', amountCents: 2 },
    { fromAccountId: bigSource, toAccountNumber: '099-900008', amountCents: 1 },
    { fromAccountId: bigSource, toAccountNumber: '010-123456', amountCents: 1 },
  ];
  for (const body of cases) {
    assert.deepEqual(
      await transfer(body),
      { status: 500, json: { error: 'Something went wrong' } },
      JSON.stringify(body),
    );
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal(audited().length, 0);

  // Exactly reaching Number.MAX_SAFE_INTEGER is still fine.
  const exact = await transfer({
    fromAccountId: source,
    toAccountNumber: '099-900009',
    amountCents: 1,
  });
  assert.equal(exact.status, 201);
  assert.equal(await balance('099-900009'), BigInt(Number.MAX_SAFE_INTEGER));
});

test('a failure part-way through rolls everything back, with a 500 and no audit', async (t) => {
  const audited = watchAudit(t);
  t.mock.method(console, 'error', () => undefined);
  // Test-only rule that makes the credit row (the last write) fail.
  await appDb.query(
    "ALTER TABLE transactions ADD CONSTRAINT test_fail_credit CHECK (amount_cents < 0 OR description <> 'fail credit')",
  );
  actAs(USERS.dana);
  const before = await snapshot();
  const body = {
    fromAccountId: await accountId('099-100245'),
    toAccountNumber: '099-100317',
    amountCents: 500,
  };
  try {
    const response = await transfer({ ...body, description: 'fail credit' });
    assert.deepEqual(response, { status: 500, json: { error: 'Something went wrong' } });
    // The debit and its row had already been written inside the transaction: both are gone.
    assert.deepEqual(await snapshot(), before);
    assert.equal(audited().length, 0);
  } finally {
    await appDb.query('ALTER TABLE transactions DROP CONSTRAINT test_fail_credit');
  }
  const retry = await transfer(body);
  assert.equal(retry.status, 201);
  assert.equal(Number(retry.json.data!.ref.slice(3)), before.lastRefNumber + 1);
});

test('an audit failure does not undo a committed transfer', async (t) => {
  // The shared audit() catches its own errors (shared contract), so the transfer stays done.
  const logError = t.mock.method(console, 'error', () => undefined);
  await appDb.query('ALTER TABLE audit_log RENAME TO unavailable_audit_log');
  actAs(USERS.dana);
  const danaBefore = await balance('099-100245');
  try {
    const response = await transfer({
      fromAccountId: await accountId('099-100245'),
      toAccountNumber: '010-109001',
      amountCents: 100,
    });
    assert.equal(response.status, 201);
    assert.equal(await balance('099-100245'), danaBefore - 100n);
    assert.equal((await rowsWithRef(response.json.data!.ref)).length, 1);
    assert.equal(logError.mock.callCount(), 1);
  } finally {
    await appDb.query('ALTER TABLE unavailable_audit_log RENAME TO audit_log');
  }
});

test('concurrent transfers cannot overspend an account', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.tester);
  const id = await createAccount('099-900002', 1000, 1_000_000);
  const release = await holdLock(id);
  // All 8 start while the account is locked, then run one after another on the lock.
  const pending = Array.from({ length: 8 }, () =>
    transfer({ fromAccountId: id, toAccountNumber: '010-123456', amountCents: 300 }),
  );
  await new Promise((resolve) => setTimeout(resolve, 200));
  await release();
  const responses = await Promise.all(pending);

  assert.equal(responses.filter((r) => r.status === 201).length, 3);
  assert.ok(
    responses
      .filter((r) => r.status !== 201)
      .every((r) => r.status === 400 && r.json.error === 'Insufficient funds'),
  );
  assert.equal(await balance('099-900002'), 100n);
  const { rows } = await appDb.query<{ balance_after_cents: string }>(
    'SELECT balance_after_cents FROM transactions WHERE account_id = $1 ORDER BY id',
    [id],
  );
  assert.deepEqual(
    rows.map((row) => row.balance_after_cents),
    ['700', '400', '100'],
  );
  assert.equal(audited().length, 3);
});

test('concurrent transfers on different accounts allocate distinct consecutive references', async () => {
  actAs(USERS.tester);
  const sources = await Promise.all(
    ['099-900014', '099-900015', '099-900016', '099-900017'].map((number) =>
      createAccount(number, 1000, 1000),
    ),
  );
  const { lastRefNumber } = await snapshot();
  const responses = await Promise.all(
    sources.map((fromAccountId) =>
      transfer({ fromAccountId, toAccountNumber: '010-123456', amountCents: 1 }),
    ),
  );
  assert.deepEqual(
    responses.map((response) => response.status),
    [201, 201, 201, 201],
  );
  assert.deepEqual(
    responses.map((response) => Number(response.json.data!.ref.slice(3))).sort((a, b) => a - b),
    sources.map((_, i) => lastRefNumber + i + 1),
  );
});

test('concurrent transfers cannot pass the daily limit', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.tester);
  const id = await createAccount('099-900003', 1_000_000, 1000);
  const release = await holdLock(id);
  const pending = Array.from({ length: 8 }, () =>
    transfer({ fromAccountId: id, toAccountNumber: '010-123456', amountCents: 300 }),
  );
  await new Promise((resolve) => setTimeout(resolve, 200));
  await release();
  const responses = await Promise.all(pending);

  assert.equal(responses.filter((r) => r.status === 201).length, 3);
  assert.ok(
    responses
      .filter((r) => r.status !== 201)
      .every((r) => r.status === 400 && r.json.error === 'Daily limit exceeded'),
  );
  assert.equal(await balance('099-900003'), 1_000_000n - 900n);
  assert.equal(audited().length, 3);
});

test('opposite-direction transfers between two accounts all finish and keep the total', async (t) => {
  const audited = watchAudit(t);
  actAs(USERS.tester);
  const a = await createAccount('099-900004', 100_000, 1_000_000);
  const b = await createAccount('099-900005', 100_000, 1_000_000);
  const rowsBefore = (await snapshot()).rows;

  // Half go a → b, half b → a, all at once. Locking in id order means no deadlock (a 500).
  const responses = await Promise.all(
    Array.from({ length: 16 }, (_, i) =>
      i % 2 === 0
        ? transfer({ fromAccountId: a, toAccountNumber: '099-900005', amountCents: 100 })
        : transfer({ fromAccountId: b, toAccountNumber: '099-900004', amountCents: 70 }),
    ),
  );
  assert.deepEqual(
    responses.map((r) => r.status),
    Array(16).fill(201),
  );
  assert.equal(await balance('099-900004'), 100_000n - 8n * 100n + 8n * 70n);
  assert.equal(await balance('099-900005'), 100_000n + 8n * 100n - 8n * 70n);
  assert.equal((await snapshot()).rows, rowsBefore + 32);
  const refs = responses.map((r) => r.json.data!.ref);
  assert.equal(new Set(refs).size, 16);

  // Every row's balance_after_cents matches its account's balance at that point.
  for (const id of [a, b]) {
    const { rows } = await appDb.query<{ amount_cents: string; balance_after_cents: string }>(
      'SELECT amount_cents, balance_after_cents FROM transactions WHERE account_id = $1 ORDER BY id',
      [id],
    );
    let running = 100_000n;
    for (const row of rows) {
      running += BigInt(row.amount_cents);
      assert.equal(BigInt(row.balance_after_cents), running);
    }
  }
  assert.equal(audited().length, 16);
});

test('an invalid, expired or locked-out session gets 401, changing nothing', async (t) => {
  const audited = watchAudit(t);
  const from = await createAccount('099-900011', 100_000, 1_000_000);
  const body = { fromAccountId: from, toAccountNumber: '010-123456', amountCents: 100 };
  const before = await snapshot();
  const notLoggedIn = { status: 401, json: { error: 'Not logged in' } };

  for (const cookie of ['sid=', `sid=${'0'.repeat(64)}`, `sid=${USERS.tester}`]) {
    assert.deepEqual(await transfer(body, cookie), notLoggedIn, cookie);
  }

  // Expired: a fresh session of the owner whose expiry is moved into the past.
  const expired = await sessionCookie(USERS.tester);
  await appDb.query("UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id = $1", [
    expired.slice(expired.indexOf('=') + 1),
  ]);
  assert.deepEqual(await transfer(body, expired), notLoggedIn);

  // Locked after logging in: none of the owner's sessions can send money any more.
  const fresh = await sessionCookie(USERS.tester);
  await appDb.query("UPDATE users SET status = 'locked' WHERE id = $1", [USERS.tester]);
  try {
    for (const cookie of [fresh, cookies.get(USERS.tester)!]) {
      assert.deepEqual(await transfer(body, cookie), notLoggedIn);
    }
  } finally {
    await appDb.query("UPDATE users SET status = 'active' WHERE id = $1", [USERS.tester]);
  }

  assert.deepEqual(await snapshot(), before);
  assert.equal(audited().length, 0);
  // Unlocked again, the same real session works.
  assert.equal((await transfer(body, fresh)).status, 201);
});

test('a transfer shows up in GET /api/accounts and GET /api/transactions, only for its owners', async (t) => {
  watchAudit(t);
  actAs(USERS.dana);
  const danaCurrent = await accountId('099-100245');
  const danaSavings = await accountId('099-100388');
  const yoavCurrent = await accountId('099-100317');
  const response = await transfer({
    fromAccountId: danaCurrent,
    toAccountNumber: '099-100317',
    amountCents: 4321,
    description: 'Integration check',
  });
  assert.equal(response.status, 201);
  const { ref, balanceAfterCents } = response.json.data!;

  type Account = { id: number; balanceCents: number };
  type Item = { ref: string; accountId: number; amountCents: number; createdAt: string };
  type Page = { items: Item[]; total: number };

  // Accounts: Dana's source shows the response's new balance; Yoav's shows his credit.
  const danaAccounts = await getAs<Account[]>(USERS.dana, '/accounts');
  assert.equal(
    danaAccounts.json.data!.find((account) => account.id === danaCurrent)!.balanceCents,
    balanceAfterCents,
  );
  const yoavAccounts = await getAs<Account[]>(USERS.yoav, '/accounts');
  assert.equal(yoavAccounts.json.data![0].balanceCents, Number(await balance('099-100317')));

  // Transactions (CMP-13): the newest row for each side, with its own sign and account.
  const danaPage = await getAs<Page>(USERS.dana, '/transactions?page=1');
  assert.deepEqual(
    [danaPage.json.data!.items[0].ref, danaPage.json.data!.items[0].accountId],
    [ref, danaCurrent],
  );
  assert.equal(danaPage.json.data!.items[0].amountCents, -4321);
  const yoavPage = await getAs<Page>(USERS.yoav, '/transactions?page=1');
  assert.deepEqual(
    [yoavPage.json.data!.items[0].ref, yoavPage.json.data!.items[0].amountCents],
    [ref, 4321],
  );

  // With accountId (CMP-13 / PR #25): only in the account it belongs to.
  const has = async (userId: number, id: number) =>
    (await getAs<Page>(userId, `/transactions?accountId=${id}`)).json.data!.items.some(
      (item) => item.ref === ref,
    );
  assert.equal(await has(USERS.dana, danaCurrent), true);
  assert.equal(await has(USERS.dana, danaSavings), false);
  assert.equal(await has(USERS.yoav, yoavCurrent), true);

  // Nobody else sees it, and Dana cannot reach Yoav's side by account id.
  const maya = await getAs<Page>(USERS.maya, '/transactions?page=1');
  assert.ok(!maya.json.data!.items.some((item) => item.ref === ref));
  assert.deepEqual(await getAs(USERS.dana, `/transactions?accountId=${yoavCurrent}`), {
    status: 404,
    json: { error: 'Account not found' },
  });

  // Migration 005: both rows have a timestamp, the one the API returns.
  const { rows } = await appDb.query<{ created_at: Date | null }>(
    'SELECT created_at FROM transactions WHERE ref = $1',
    [ref],
  );
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.created_at !== null));
  assert.equal(danaPage.json.data!.items[0].createdAt, rows[0].created_at!.toISOString());
});

test('rejects exhausted references, whether the last value is in history or was allocated', async (t) => {
  const audited = watchAudit(t);
  t.mock.method(console, 'error', () => undefined);
  actAs(USERS.tester);
  const fromAccountId = await createAccount('099-900018', 1000, 1000);
  const body = { fromAccountId, toAccountNumber: '010-123456', amountCents: 1 };
  const lastRef = 'TX-999999';
  const unavailable = { status: 500, json: { error: 'Something went wrong' } };
  await appDb.query('UPDATE transfer_reference_counters SET last_value = $1', [999998]);

  const existingId = await insertHistoryRef(fromAccountId, lastRef);
  const before = await snapshot();
  assert.deepEqual(await transfer(body), unavailable);
  assert.deepEqual(await snapshot(), before);
  assert.equal(audited().length, 0);

  await appDb.query('DELETE FROM transactions WHERE id = $1', [existingId]);
  const last = await transfer(body);
  assert.equal(last.status, 201);
  assert.equal(last.json.data!.ref, lastRef);
  const atLimit = await snapshot();
  assert.equal(atLimit.lastRefNumber, 999999);
  assert.deepEqual(await transfer(body), unavailable);
  assert.deepEqual(await snapshot(), atLimit);
  assert.equal(audited().length, 1);
});
