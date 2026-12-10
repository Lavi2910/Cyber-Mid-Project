import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import type { TestContext } from 'node:test';
import pg from 'pg';

// "TX-" and a version 4 UUID from crypto.randomUUID().
const REF = /^TX-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type TransferResponse = { data?: { ref: string; balanceAfterCents: number }; error?: string };
type Row = {
  account_number: string;
  ref: string;
  description: string;
  category: string;
  amount_cents: string;
  balance_after_cents: string;
};

// The seed users from specs/shared-contracts.md, plus one test-only customer.
const USERS = {
  admin: 100001,
  dana: 100245,
  yoav: 100317,
  maya: 100512,
  omer: 100688,
  tester: 100900,
};

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp11_transfers_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
let appServer: Server | undefined;
let appDb: pg.Pool;
let actAs: (userId: number | null) => void;
let origin: string;

async function runSqlFile(db: pg.Pool, path: string): Promise<void> {
  await db.query(await readFile(new URL(`../../../../db/${path}`, import.meta.url), 'utf8'));
}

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
  const { config } = await import('../../config.ts');
  const { app } = await import('../../app.ts');
  actAs = (userId) => {
    config.devUserId = userId;
  };

  await runSqlFile(db, 'migrations/001_auth.sql');
  await runSqlFile(db, 'migrations/002_accounts.sql');
  await db.query(
    `INSERT INTO users (id, username, password_hash, display_name, role)
     VALUES ($1, 'admin', 'test-only', 'Site Administrator', 'admin'),
            ($2, 'dana.k', 'test-only', 'Dana Katz', 'customer'),
            ($3, 'yoav.l', 'test-only', 'Yoav Levi', 'customer'),
            ($4, 'maya.c', 'test-only', 'Maya Cohen', 'customer'),
            ($5, 'omer.s', 'test-only', 'Omer Shapiro', 'customer'),
            ($6, 'tester', 'test-only', 'Test Customer', 'customer')`,
    [USERS.admin, USERS.dana, USERS.yoav, USERS.maya, USERS.omer, USERS.tester],
  );
  await runSqlFile(db, 'seeds/002_accounts.sql');

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/transfers`;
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
  } finally {
    await control.end();
    process.env.DATABASE_URL = databaseUrl;
  }
});

// Sends a transfer. A string body is sent as-is, to test bodies that are not objects.
async function transfer(body: unknown) {
  const response = await fetch(origin, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { status: response.status, json: (await response.json()) as TransferResponse };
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

// Every balance and the number of history rows: a refused transfer must leave both alone.
async function snapshot() {
  const { rows: balances } = await appDb.query(
    'SELECT id, balance_cents FROM accounts ORDER BY id',
  );
  const { rows: history } = await appDb.query('SELECT count(*)::int AS count FROM transactions');
  return { balances, rows: history[0].count as number };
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

// Counts transfer.created events. The shared audit() is still the console stub (CMP-23).
function watchAudit(t: TestContext) {
  const info = t.mock.method(console, 'info', () => undefined);
  return () =>
    info.mock.calls
      .map((call) => call.arguments[1] as { actorId: number; event: string })
      .filter((entry) => entry?.event === 'transfer.created');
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
  assert.match(ref, REF);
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
  try {
    actAs(USERS.dana);
    const before = await snapshot();
    const response = await transfer({
      fromAccountId: await accountId('099-100245'),
      toAccountNumber: '099-100317',
      amountCents: 500,
      description: 'fail credit',
    });
    assert.deepEqual(response, { status: 500, json: { error: 'Something went wrong' } });
    // The debit and its row had already been written inside the transaction: both are gone.
    assert.deepEqual(await snapshot(), before);
    assert.equal(audited().length, 0);
  } finally {
    await appDb.query('ALTER TABLE transactions DROP CONSTRAINT test_fail_credit');
  }
});

test('an audit failure does not undo a committed transfer', async (t) => {
  // The shared audit() catches its own errors (shared contract), so the transfer stays done.
  t.mock.method(console, 'info', () => {
    throw new Error('audit sink down');
  });
  actAs(USERS.dana);
  const danaBefore = await balance('099-100245');
  const response = await transfer({
    fromAccountId: await accountId('099-100245'),
    toAccountNumber: '010-109001',
    amountCents: 100,
  });
  assert.equal(response.status, 201);
  assert.equal(await balance('099-100245'), danaBefore - 100n);
  assert.equal((await rowsWithRef(response.json.data!.ref)).length, 1);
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
  assert.ok(refs.every((ref) => REF.test(ref)));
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
