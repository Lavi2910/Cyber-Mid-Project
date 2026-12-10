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

// The seed users from specs/shared-contracts.md, so the real CMP-9 seed can run unchanged.
const USERS = {
  admin: 100001,
  dana: 100245,
  yoav: 100317,
  maya: 100512,
  omer: 100688,
};

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp10_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
let appServer: Server | undefined;
let appDb: pg.Pool | undefined;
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
            ($5, 'omer.s', 'test-only', 'Omer Shapiro', 'customer')`,
    [USERS.admin, USERS.dana, USERS.yoav, USERS.maya, USERS.omer],
  );
  await runSqlFile(db, 'seeds/002_accounts.sql');

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/accounts`;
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

async function getAccounts(query = '', headers: Record<string, string> = {}) {
  const response = await fetch(origin + query, { headers });
  return {
    status: response.status,
    json: (await response.json()) as { data?: Account[]; error?: string },
  };
}

function withoutIds(accounts: Account[] | undefined) {
  return accounts?.map(({ id: _id, ...rest }) => rest);
}

test('rejects requests without a signed-in user', async () => {
  actAs(null);
  assert.deepEqual(await getAccounts(), { status: 401, json: { error: 'Not logged in' } });
});

test("returns the signed-in customer's accounts in id order with numeric money", async () => {
  actAs(USERS.dana);
  const { status, json } = await getAccounts();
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

test('never returns another user’s accounts', async () => {
  actAs(USERS.yoav);
  const yoav = await getAccounts();
  assert.equal(yoav.status, 200);
  assert.deepEqual(
    yoav.json.data!.map((account) => account.numberLast4),
    ['0317'],
  );

  actAs(USERS.dana);
  const dana = await getAccounts();
  // Query parameters are ignored: the owner always comes from the session.
  for (const query of [
    `?userId=${USERS.yoav}`,
    `?user_id=${USERS.yoav}`,
    `?id=${yoav.json.data![0].id}`,
  ]) {
    assert.deepEqual(await getAccounts(query), dana);
  }
  assert.ok(!dana.json.data!.some((account) => account.numberLast4 === '0317'));
});

test('client-supplied user ids in headers are ignored too', async () => {
  actAs(USERS.dana);
  const dana = await getAccounts();
  for (const header of ['X-User-Id', 'User-Id', 'X-Forwarded-User']) {
    assert.deepEqual(await getAccounts('', { [header]: String(USERS.yoav) }), dana);
  }
});

test('a user without accounts gets an empty list', async () => {
  actAs(USERS.admin);
  assert.deepEqual(await getAccounts(), { status: 200, json: { data: [] } });
});

test('a balance that is not a safe integer fails without leaking details', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  await appDb!.query(
    "UPDATE accounts SET balance_cents = 9007199254740993 WHERE account_number = '099-100688'",
  );
  actAs(USERS.omer);
  assert.deepEqual(await getAccounts(), {
    status: 500,
    json: { error: 'Something went wrong' },
  });
  assert.equal(logged.mock.callCount(), 1);
});

test('a database error returns 500 without SQL or stack details', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  // Rename a column so the real query fails inside PostgreSQL, then put it back.
  // (Renaming the table would not work: search_path falls back to public.accounts.)
  await appDb!.query('ALTER TABLE accounts RENAME COLUMN balance_cents TO balance_hidden');
  try {
    actAs(USERS.dana);
    assert.deepEqual(await getAccounts(), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
  } finally {
    await appDb!.query('ALTER TABLE accounts RENAME COLUMN balance_hidden TO balance_cents');
  }
});

test('money at the safe integer limits is exact; one past the limit is a 500', async (t) => {
  const logged = t.mock.method(console, 'error', () => undefined);
  actAs(USERS.omer);
  // MAX_SAFE_INTEGER = 2^53 - 1. The values are bound as strings so JS never rounds them.
  for (const cents of ['9007199254740991', '-9007199254740991']) {
    await appDb!.query(
      "UPDATE accounts SET balance_cents = $1 WHERE account_number = '099-100688'",
      [cents],
    );
    const { status, json } = await getAccounts();
    assert.equal(status, 200);
    assert.equal(json.data![0].balanceCents, Number(cents));
    assert.ok(Number.isSafeInteger(json.data![0].balanceCents));
  }
  for (const cents of ['9007199254740992', '-9007199254740992']) {
    await appDb!.query(
      "UPDATE accounts SET balance_cents = $1 WHERE account_number = '099-100688'",
      [cents],
    );
    assert.deepEqual(await getAccounts(), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
  }
  assert.equal(logged.mock.callCount(), 2);
});
