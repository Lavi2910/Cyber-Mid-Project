import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

type Customer = {
  id: number;
  displayName: string;
  username: string;
  role: string;
  status: string;
  balanceCents: number;
};
const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');
const schema = `cmp21_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
let db: pg.Pool;
let appServer: Server;
let origin: string;
let currentCookie = '';

function useActor(id: number | null): void {
  currentCookie = id === null ? '' : `sid=admin-test-session-${id}`;
}

before(async () => {
  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  url.searchParams.set(
    'options',
    `${url.searchParams.get('options') ?? ''} -csearch_path=${schema},public`.trim(),
  );
  process.env.DATABASE_URL = url.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';
  ({ db } = await import('../../lib/db.ts'));
  const { app } = await import('../../app.ts');
  for (const name of ['001_auth.sql', '002_accounts.sql']) {
    await db.query(
      await readFile(new URL(`../../../../db/migrations/${name}`, import.meta.url), 'utf8'),
    );
  }
  await db.query(`INSERT INTO users (id, username, password_hash, display_name, email, role, status)
    VALUES (1, 'staff', 'test-only', 'Admin', 'staff@example.test', 'admin', 'active'),
           (2, 'dana.k', 'test-only', 'Dana Katz', 'dana@example.test', 'customer', 'active'),
           (3, 'yoav.l', 'test-only', 'Yoav Levi', 'yoav@example.test', 'customer', 'locked'),
           (4, 'literal%_user', 'test-only', 'No accounts', 'unique@example.test', 'customer', 'active')`);
  await db.query(`INSERT INTO accounts (user_id, type, account_number, number_last4, balance_cents, daily_limit_cents)
    VALUES (2, 'current', '099-000002', '0002', 12345, 50000),
           (2, 'credit_card', '099-000003', '0003', -2345, 50000),
           (3, 'current', '099-000004', '0004', -500, 50000),
           (1, 'current', '099-000001', '0001', 999, 50000)`);
  await db.query(
    `INSERT INTO sessions (id, user_id, expires_at)
     VALUES ('admin-test-session-1', 1, now() + interval '1 hour'),
            ('admin-test-session-2', 2, now() + interval '1 hour')`,
  );
  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/admin/users`;
});

after(async () => {
  try {
    if (appServer)
      await new Promise<void>((resolve, reject) =>
        appServer.close((error) => (error ? reject(error) : resolve())),
      );
    await db?.end();
    // This random schema belongs exclusively to this test process.
    await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await control.end();
    process.env.DATABASE_URL = databaseUrl;
  }
});

async function request(query = '') {
  const response = await fetch(origin + query, {
    headers: currentCookie === '' ? undefined : { Cookie: currentCookie },
  });
  return {
    status: response.status,
    json: (await response.json()) as { data: Customer[]; error?: string },
  };
}

test('customer directory requires an authenticated admin and validates search', async () => {
  useActor(null);
  assert.deepEqual(await request(), { status: 401, json: { error: 'Not logged in' } });
  useActor(2);
  assert.deepEqual(await request(), { status: 403, json: { error: 'Admins only' } });
  useActor(1);
  for (const query of ['?q=a&q=b', '?q=a&q=a', '?q=%00', '?q[x]=dana', '?q[]=dana']) {
    assert.deepEqual(await request(query), {
      status: 400,
      json: { error: 'Search must be a single text value' },
    });
  }
});

test('directory lists customers only with aggregate, negative and zero balances', async () => {
  useActor(1);
  const response = await request();
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.data, [
    {
      id: 2,
      displayName: 'Dana Katz',
      username: 'dana.k',
      role: 'customer',
      status: 'active',
      balanceCents: 10000,
    },
    {
      id: 4,
      displayName: 'No accounts',
      username: 'literal%_user',
      role: 'customer',
      status: 'active',
      balanceCents: 0,
    },
    {
      id: 3,
      displayName: 'Yoav Levi',
      username: 'yoav.l',
      role: 'customer',
      status: 'locked',
      balanceCents: -500,
    },
  ]);
  assert.deepEqual(await request('?q=%20%20'), response);
});

test('search matches name, username and email literally without SQL interpolation', async () => {
  useActor(1);
  for (const [query, ids] of [
    ['KATZ', [2]],
    ['YOAV.L', [3]],
    ['UNIQUE@EXAMPLE', [4]],
    ['%', [4]],
    ['_', [4]],
    ["' OR 1=1 --", []],
    ['unmatched', []],
    ['  Dana  ', [2]],
  ] as const) {
    const response = await request(`?q=${encodeURIComponent(query)}`);
    assert.equal(response.status, 200);
    assert.deepEqual(
      response.json.data.map(({ id }) => id),
      [...ids],
    );
  }
});

test('unsafe aggregate balances fail without rounding or leaking database details', async (t) => {
  useActor(1);
  t.mock.method(console, 'error', () => undefined);
  await db.query('UPDATE accounts SET balance_cents = $1 WHERE user_id = $2', [
    '9007199254740991',
    2,
  ]);
  try {
    assert.deepEqual(await request('?q=dana'), {
      status: 500,
      json: { error: 'Something went wrong' },
    });
  } finally {
    await db.query('UPDATE accounts SET balance_cents = $1 WHERE user_id = $2', [0, 2]);
  }
});
