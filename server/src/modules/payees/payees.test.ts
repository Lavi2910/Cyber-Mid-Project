import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

type Payee = { id: number; name: string; accountNumber: string };

// The seed users from specs/shared-contracts.md, so the real CMP-9 seed runs unchanged.
const USERS = { admin: 100001, dana: 100245, yoav: 100317, maya: 100512, omer: 100688 };

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp11_payees_${randomUUID().replaceAll('-', '')}`;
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
  origin = `http://127.0.0.1:${address.port}/api/payees`;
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

async function getPayees(query = '', headers: Record<string, string> = {}) {
  const response = await fetch(origin + query, { headers });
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
