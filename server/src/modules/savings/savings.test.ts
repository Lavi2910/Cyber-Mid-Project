import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `savings_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
const password = randomUUID();
let appDb: pg.Pool;
let server: Server;
let apiOrigin: string;
let cookie: string;

async function sql(path: string): Promise<string> {
  return readFile(new URL(`../../../../db/${path}`, import.meta.url), 'utf8');
}

async function seed(db: pg.Pool, path: string): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.seed_user_password', $1, true)", [password]);
    await client.query(await sql(path));
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function request(path: string, method = 'GET', body?: unknown): Promise<Response> {
  return fetch(`${apiOrigin}${path}`, {
    method,
    headers: {
      Cookie: cookie,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

before(async () => {
  const { rows: extensions } = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace FROM pg_extension e
     JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto'`,
  );
  assert.ok(extensions[0]);
  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  url.searchParams.set('options', `-csearch_path=${schema}`);
  process.env.DATABASE_URL = url.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';

  const { db } = await import('../../lib/db.ts');
  appDb = db;
  const { app } = await import('../../app.ts');
  for (const migration of [
    '001_users.sql',
    '002_sessions.sql',
    '004_accounts.sql',
    '005_payees.sql',
    '006_transactions.sql',
    '009_audit_log.sql',
    '010_savings.sql',
  ]) {
    await db.query(await sql(`migrations/${migration}`));
  }
  await db.query(`
    CREATE FUNCTION "${schema}".crypt(text, text) RETURNS text
    LANGUAGE SQL IMMUTABLE STRICT RETURN ${extensions[0].namespace}.crypt($1, $2)
  `);
  await db.query(`
    CREATE FUNCTION "${schema}".gen_salt(text, integer) RETURNS text
    LANGUAGE SQL VOLATILE STRICT RETURN ${extensions[0].namespace}.gen_salt($1, $2)
  `);
  await seed(db, 'seeds/001_users.sql');
  await seed(db, 'seeds/003_accounts.sql');
  await seed(db, 'seeds/008_savings.sql');

  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  apiOrigin = `http://127.0.0.1:${address.port}/api`;
  const login = await fetch(`${apiOrigin}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'dana.k', password, portal: 'customer' }),
  });
  assert.equal(login.status, 200);
  cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
});

after(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await appDb.end();
  await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await control.end();
  process.env.DATABASE_URL = databaseUrl;
});

test('requires login and lists the seeded flexible savings', async () => {
  const anonymous = await fetch(`${apiOrigin}/savings`);
  assert.equal(anonymous.status, 401);
  const response = await request('/savings');
  assert.equal(response.status, 200);
  const body = (await response.json()) as { data: Array<{ name: string; plan: string }> };
  assert.ok(body.data.some((entry) => entry.name === 'Savings' && entry.plan === 'flexible'));
});

test('opens, deposits and partially redeems flexible savings atomically', async () => {
  const { rows: accounts } = await appDb.query<{ id: number }>(
    "SELECT id FROM accounts WHERE user_id = 100245 AND type = 'current'",
  );
  const currentId = accounts[0].id;
  async function dailyUsed() {
    const response = await request('/accounts');
    const { data } = (await response.json()) as { data: { id: number; dailyUsedCents: number }[] };
    return data.find((account) => account.id === currentId)!.dailyUsedCents;
  }
  const usedBefore = await dailyUsed();
  for (const terms of [
    { plan: 'fixed', maturityDate: null },
    { plan: 'flexible', maturityDate: '2999-12-31' },
  ]) {
    const invalid = await request('/savings', 'POST', {
      fromAccountId: currentId,
      name: 'Car',
      initialAmountCents: 10000,
      ...terms,
    });
    assert.equal(invalid.status, 400);
  }
  let response = await request('/savings', 'POST', {
    fromAccountId: currentId,
    name: 'Car',
    plan: 'flexible',
    maturityDate: null,
    initialAmountCents: 10000,
  });
  assert.equal(response.status, 201);
  const opened = (await response.json()) as {
    data: { savings: { id: number; balanceCents: number } };
  };
  assert.equal(opened.data.savings.balanceCents, 10000);
  assert.equal(await dailyUsed(), usedBefore);
  const missing = await request(`/savings/${opened.data.savings.id}/redemptions`, 'POST', {
    toAccountId: currentId,
  });
  assert.equal(missing.status, 400);

  response = await request(`/savings/${opened.data.savings.id}/deposits`, 'POST', {
    fromAccountId: currentId,
    amountCents: 500,
  });
  assert.equal(response.status, 201);
  assert.equal(
    ((await response.json()) as { data: { savingsBalanceCents: number } }).data.savingsBalanceCents,
    10500,
  );

  assert.equal(await dailyUsed(), usedBefore);
  response = await request(`/savings/${opened.data.savings.id}/redemptions`, 'POST', {
    toAccountId: currentId,
    amountCents: 250,
  });
  assert.equal(response.status, 201);
  const redeemed = (await response.json()) as {
    data: {
      penaltyCents: number;
      savingsBalanceCents: number;
      status: string;
      redeemedCents: number;
      creditedCents: number;
    };
  };
  assert.equal(redeemed.data.penaltyCents, 0);
  assert.equal(redeemed.data.savingsBalanceCents, 10250);
  assert.equal(redeemed.data.status, 'active');
  assert.equal(redeemed.data.redeemedCents, 250);
  assert.equal(redeemed.data.creditedCents, 250);
});

test('fixed savings reject deposits and charge five percent for early full redemption', async () => {
  const { rows: accounts } = await appDb.query<{ id: number }>(
    "SELECT id FROM accounts WHERE user_id = 100245 AND type = 'current'",
  );
  const currentId = accounts[0].id;
  let response = await request('/savings', 'POST', {
    fromAccountId: currentId,
    name: 'House',
    plan: 'fixed',
    maturityDate: '2999-12-31',
    initialAmountCents: 10000,
  });
  const opened = (await response.json()) as { data: { savings: { id: number } } };
  assert.equal(response.status, 201);

  response = await request(`/savings/${opened.data.savings.id}/deposits`, 'POST', {
    fromAccountId: currentId,
    amountCents: 1,
  });
  assert.equal(response.status, 409);

  response = await request(`/savings/${opened.data.savings.id}/redemptions`, 'POST', {
    toAccountId: currentId,
  });
  assert.equal(response.status, 201);
  const result = (await response.json()) as {
    data: { redeemedCents: number; penaltyCents: number; creditedCents: number; status: string };
  };
  assert.equal(result.data.redeemedCents, 10000);
  assert.equal(result.data.penaltyCents, 500);
  assert.equal(result.data.creditedCents, 9500);
  assert.equal(result.data.status, 'redeemed');
});

test('ordinary transfers reject savings and credit cards as sources', async () => {
  const { rows } = await appDb.query<{ id: number; type: string }>(
    "SELECT id, type FROM accounts WHERE user_id = 100245 AND type IN ('savings', 'credit_card') ORDER BY id",
  );
  for (const account of rows) {
    const response = await request('/transfers', 'POST', {
      fromAccountId: account.id,
      toAccountNumber: '010-123456',
      amountCents: 100,
      description: 'Not allowed',
    });
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'Invalid source account type' });
  }
});
