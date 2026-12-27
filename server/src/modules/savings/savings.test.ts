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
    '011_savings.sql',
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
    expectedPenaltyCents: 500,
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

async function fixture(plan = 'flexible', initialAmountCents = 1000) {
  const {
    rows: [current],
  } = await appDb.query<{ id: number }>(
    "SELECT id FROM accounts WHERE user_id=100245 AND type='current'",
  );
  const response = await request('/savings', 'POST', {
    fromAccountId: current.id,
    name: 'Test',
    plan,
    initialAmountCents,
    maturityDate: plan === 'fixed' ? '2999-12-31' : null,
  });
  assert.equal(response.status, 201);
  const {
    data: { savings },
  } = (await response.json()) as { data: { savings: { id: number; accountId: number } } };
  return { currentId: current.id, ...savings };
}

async function balance(id: number) {
  const {
    rows: [account],
  } = await appDb.query<{ balance_cents: string }>(
    'SELECT balance_cents FROM accounts WHERE id=$1',
    [id],
  );
  return Number(account.balance_cents);
}

test('only flexible savings allow a zero opening deposit', async () => {
  const { currentId } = await fixture('flexible', 0);
  const body = {
    fromAccountId: currentId,
    name: 'Test',
    plan: 'fixed',
    maturityDate: '2999-12-31',
    initialAmountCents: 0,
  };
  assert.equal((await request('/savings', 'POST', body)).status, 400);
  assert.equal((await request('/savings', 'POST', { ...body, initialAmountCents: 1 })).status, 201);
});

test('mature fixed savings return the entire balance without penalty', async () => {
  const { id, currentId } = await fixture('fixed');
  await appDb.query(
    "UPDATE savings SET maturity_date=(now() AT TIME ZONE 'UTC')::date WHERE id=$1",
    [id],
  );
  const before = await balance(currentId);
  const response = await request(`/savings/${id}/redemptions`, 'POST', {
    toAccountId: currentId,
    expectedPenaltyCents: 0,
  });
  assert.equal(response.status, 201);
  const { data } = (await response.json()) as { data: { penaltyCents: number } };
  assert.equal(data.penaltyCents, 0);
  assert.equal(await balance(currentId), before + 1000);
});

test('two concurrent full redemptions credit the current account once', async () => {
  const { id, currentId, accountId } = await fixture();
  const before = await balance(currentId);
  const redeem = () =>
    request(`/savings/${id}/redemptions`, 'POST', { toAccountId: currentId, amountCents: 1000 });
  const results = await Promise.all([redeem(), redeem()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await balance(currentId), before + 1000);
  assert.equal(await balance(accountId), 0);
});

test('cannot deposit into another customer’s savings', async () => {
  const { id, currentId, accountId } = await fixture();
  await appDb.query('UPDATE accounts SET user_id=$1 WHERE id=$2', [100317, accountId]);
  const before = await balance(currentId);
  const result = await request(`/savings/${id}/deposits`, 'POST', {
    fromAccountId: currentId,
    amountCents: 50,
  });
  assert.equal(result.status, 404);
  assert.equal(await balance(currentId), before);
  assert.equal(await balance(accountId), 1000);
});

test('closed savings reject deposits and redemptions', async () => {
  const { id, currentId, accountId } = await fixture();
  const path = `/savings/${id}`;
  const redeem = () =>
    request(path + '/redemptions', 'POST', { toAccountId: currentId, amountCents: 1000 });
  assert.equal((await redeem()).status, 201);
  const before = await balance(currentId);
  assert.equal(
    (await request(path + '/deposits', 'POST', { fromAccountId: currentId, amountCents: 50 }))
      .status,
    409,
  );
  assert.equal((await redeem()).status, 409);
  assert.equal(await balance(currentId), before);
  assert.equal(await balance(accountId), 0);
});

async function preview(id: number) {
  const response = await request('/savings');
  const { data } = (await response.json()) as {
    data: { id: number; penaltyCents: number; status: string }[];
  };
  const item = data.find((entry) => entry.id === id);
  assert.ok(item);
  return item;
}

test('closing empty flexible savings is explicit and creates no transactions', async () => {
  const { id, currentId, accountId } = await fixture('flexible', 0);
  const before = await balance(currentId);
  const path = `/savings/${id}/redemptions`;
  const body = { toAccountId: currentId, closeEmpty: true };
  assert.equal((await request(path, 'POST', { toAccountId: currentId })).status, 400);
  const result = await request(path, 'POST', body);
  assert.equal(result.status, 201);
  const { data } = (await result.json()) as { data: { ref: string | null; creditedCents: number } };
  assert.equal(data.ref, null);
  assert.equal(data.creditedCents, 0);
  assert.equal((await preview(id)).status, 'redeemed');
  assert.equal((await request(path, 'POST', body)).status, 409);
  assert.equal(await balance(currentId), before);
  assert.equal(
    (await appDb.query('SELECT id FROM transactions WHERE account_id=$1', [accountId])).rowCount,
    0,
  );
});

test('an intervening deposit prevents empty closure', async () => {
  const { id, currentId, accountId } = await fixture('flexible', 0);
  assert.equal(
    (
      await request(`/savings/${id}/deposits`, 'POST', {
        fromAccountId: currentId,
        amountCents: 10,
      })
    ).status,
    201,
  );
  const before = await balance(currentId);
  const result = await request(`/savings/${id}/redemptions`, 'POST', {
    toAccountId: currentId,
    closeEmpty: true,
  });
  assert.equal(result.status, 409);
  assert.equal((await preview(id)).status, 'active');
  assert.equal(await balance(accountId), 10);
  assert.equal(await balance(currentId), before);
});

test('fixed redemption requires the current server fee even across maturity', async () => {
  const { id, currentId, accountId } = await fixture('fixed', 101);
  const before = await balance(currentId);
  const path = `/savings/${id}/redemptions`;
  const body = { toAccountId: currentId };
  const fee = (await preview(id)).penaltyCents;
  assert.equal(fee, 6);
  assert.equal((await request(path, 'POST', body)).status, 400);
  assert.equal((await request(path, 'POST', { ...body, closeEmpty: true })).status, 400);
  const redeem = (expectedPenaltyCents: number) =>
    request(path, 'POST', { ...body, expectedPenaltyCents });
  assert.equal((await redeem(0)).status, 409);
  await appDb.query(
    "UPDATE savings SET maturity_date=(now() AT TIME ZONE 'UTC')::date WHERE id=$1",
    [id],
  );
  assert.equal((await redeem(fee)).status, 409);
  assert.equal(await balance(currentId), before);
  assert.equal(await balance(accountId), 101);
  const updated = await preview(id);
  assert.equal(updated.penaltyCents, 0);
  assert.equal((await redeem(updated.penaltyCents)).status, 201);
  assert.equal(await balance(currentId), before + 101);
});

test('concurrent deposits cannot spend the same current balance twice', async () => {
  const { id, accountId, currentId } = await fixture('flexible', 0);
  const before = await balance(currentId);
  const amountCents = Math.floor(before / 2) + 1;
  const deposit = () =>
    request(`/savings/${id}/deposits`, 'POST', { fromAccountId: currentId, amountCents });
  const results = await Promise.all([deposit(), deposit()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
  assert.deepEqual(await results.find((r) => r.status === 400)!.json(), {
    error: 'Insufficient funds',
  });
  assert.equal(await balance(currentId), before - amountCents);
  assert.equal(await balance(accountId), amountCents);
});

test('a concurrent deposit and partial redemption both affect the balances', async () => {
  const { id, accountId, currentId } = await fixture();
  const before = await balance(currentId);
  const results = await Promise.all([
    request(`/savings/${id}/deposits`, 'POST', { fromAccountId: currentId, amountCents: 300 }),
    request(`/savings/${id}/redemptions`, 'POST', { toAccountId: currentId, amountCents: 500 }),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [201, 201],
  );
  assert.equal(await balance(currentId), before + 200);
  assert.equal(await balance(accountId), 800);
  assert.equal(
    (await appDb.query('SELECT status FROM savings WHERE id=$1', [id])).rows[0].status,
    'active',
  );
});

test('failure on the last redemption write rolls back balances, history and closure', async () => {
  const { id, currentId } = await fixture();
  async function snapshot() {
    return (
      await appDb.query(`
      SELECT
        (SELECT jsonb_agg(a ORDER BY id) FROM accounts a) AS accounts,
        (SELECT jsonb_agg(s ORDER BY id) FROM savings s) AS savings,
        (SELECT jsonb_agg(t ORDER BY id) FROM transactions t) AS history,
        (SELECT count(*) FROM audit_log WHERE event='savings.redeemed') AS audits
    `)
    ).rows[0];
  }
  const before = await snapshot();
  // Fail the account type change after both history rows and the savings status were written.
  await appDb.query(
    "ALTER TABLE accounts ADD CONSTRAINT reject_closure CHECK (type <> 'redeemed_savings') NOT VALID",
  );
  try {
    const response = await request(`/savings/${id}/redemptions`, 'POST', {
      toAccountId: currentId,
      amountCents: 1000,
    });
    assert.equal(response.status, 500);
    assert.deepEqual(await snapshot(), before);
  } finally {
    await appDb.query('ALTER TABLE accounts DROP CONSTRAINT reject_closure');
  }
});
