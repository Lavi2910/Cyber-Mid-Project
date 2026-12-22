import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { AUDIT_LOG_ENTRY_LIMIT } from '../../constants.ts';

type Customer = {
  id: number;
  displayName: string;
  username: string;
  role: string;
  status: string;
  balanceCents: number;
};
type AdminTicket = {
  id: number;
  subject: string;
  status: string;
  customerName: string;
  updatedAt: string;
};
const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');
const testPassword = process.env.SEED_USER_PASSWORD;
assert.ok(testPassword, 'Set SEED_USER_PASSWORD for the authentication flow');
const schema = `cmp21_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
const PUBLIC_TABLES = ['users', 'accounts', 'sessions'];
let publicBefore: Record<string, string>;
let db: pg.Pool;
let appServer: Server;
let origin: string;
let ticketsOrigin: string;
let auditOrigin: string;
let apiOrigin: string;
let currentCookie = '';

function useActor(id: number | null): void {
  currentCookie = id === null ? '' : `sid=admin-test-session-${id}`;
}

async function publicSnapshot(): Promise<Record<string, string>> {
  const snapshot: Record<string, string> = {};
  for (const table of PUBLIC_TABLES) {
    const { rows } = await control.query<{ summary: string }>(
      `SELECT count(*) || ':' || coalesce(md5(json_agg(t ORDER BY t.id)::text), '') AS summary
       FROM public.${table} AS t`,
    );
    snapshot[table] = rows[0].summary;
  }
  return snapshot;
}

before(async () => {
  publicBefore = await publicSnapshot();
  const {
    rows: [extension],
  } = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace FROM pg_extension e
     JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto'`,
  );
  assert.ok(extension, 'The test database needs pgcrypto (run npm run migrate first)');

  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  // Never fall back to public if a fixture table is missing.
  url.searchParams.set('options', `-csearch_path=${schema}`);
  process.env.DATABASE_URL = url.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';
  ({ db } = await import('../../lib/db.ts'));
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
    await db.query(
      await readFile(new URL(`../../../../db/migrations/${name}`, import.meta.url), 'utf8'),
    );
  }
  // Authentication calls these functions without schema qualification. Expose only
  // the required pgcrypto functions instead of adding its whole schema to search_path.
  await db.query(`
    CREATE FUNCTION "${schema}".crypt(text, text) RETURNS text
    LANGUAGE SQL IMMUTABLE STRICT
    RETURN ${extension.namespace}.crypt($1, $2)
  `);
  await db.query(`
    CREATE FUNCTION "${schema}".gen_salt(text) RETURNS text
    LANGUAGE SQL VOLATILE STRICT
    RETURN ${extension.namespace}.gen_salt($1)
  `);
  await db.query(`INSERT INTO users (id, username, password_hash, display_name, email, phone, role, status)
    VALUES (1, 'staff', 'test-only', 'Admin', 'staff@example.test', '100', 'admin', 'active'),
           (2, 'dana.k', 'test-only', 'Dana Katz', 'dana@example.test', '200', 'customer', 'active'),
           (3, 'yoav.l', 'test-only', 'Yoav Levi', 'yoav@example.test', '300', 'customer', 'locked'),
           (4, 'literal%_user', 'test-only', 'No accounts', 'unique@example.test', '400', 'customer', 'active')`);
  await db.query(
    `UPDATE users
     SET password_hash = crypt($1, gen_salt('bf'))
     WHERE id IN (1, 2)`,
    [testPassword],
  );
  await db.query(`INSERT INTO tickets (id, user_id, subject, status, updated_at)
    VALUES (21, 2, 'Older open ticket', 'open', '2026-12-10T08:00:00Z'),
           (22, 3, 'Newest closed ticket', 'closed', '2026-12-11T08:00:00Z'),
           (23, 2, 'Newest tie breaker', 'open', '2026-12-11T08:00:00Z'),
           (24, 1, 'Admin-owned ticket', 'open', '2026-12-12T08:00:00Z')`);
  await db.query(`INSERT INTO ticket_messages (ticket_id, author_id, is_staff, body, created_at)
    VALUES (21, 2, false, 'Original customer message', '2026-12-10T08:00:00Z')`);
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
  apiOrigin = `http://127.0.0.1:${address.port}/api`;
  origin = `${apiOrigin}/admin/users`;
  ticketsOrigin = `${apiOrigin}/admin/tickets`;
  auditOrigin = `${apiOrigin}/admin/audit`;
});

after(async () => {
  try {
    if (appServer)
      await new Promise<void>((resolve, reject) =>
        appServer.close((error) => (error ? reject(error) : resolve())),
      );
    await db?.end();
    assert.deepEqual(await publicSnapshot(), publicBefore, 'Admin tests changed public data');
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
  const cacheResponse = await fetch(origin, { headers: { Cookie: currentCookie } });
  assert.equal(cacheResponse.headers.get('cache-control'), 'private, no-store');
  await cacheResponse.arrayBuffer();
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

test('support inbox requires an admin and lists every customer ticket by latest activity', async () => {
  useActor(null);
  let response = await fetch(ticketsOrigin);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Not logged in' });

  useActor(2);
  response = await fetch(ticketsOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'Admins only' });

  useActor(1);
  response = await fetch(ticketsOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = (await response.json()) as { data: AdminTicket[] };
  assert.deepEqual(
    body.data.map(({ id, subject, status, customerName }) => ({
      id,
      subject,
      status,
      customerName,
    })),
    [
      {
        id: 23,
        subject: 'Newest tie breaker',
        status: 'open',
        customerName: 'Dana Katz',
      },
      {
        id: 22,
        subject: 'Newest closed ticket',
        status: 'closed',
        customerName: 'Yoav Levi',
      },
      {
        id: 21,
        subject: 'Older open ticket',
        status: 'open',
        customerName: 'Dana Katz',
      },
    ],
  );
  assert.ok(body.data.every((ticket) => !Number.isNaN(Date.parse(ticket.updatedAt))));
  assert.ok(
    body.data.every((ticket) => ticket.id !== 24),
    'Admin-owned tickets stay out of the customer inbox',
  );
});

test('audit log persists named and anonymous events and is restricted to admins', async (t) => {
  const index = await db.query<{ indexdef: string }>(
    `SELECT indexdef FROM pg_indexes
     WHERE schemaname = current_schema() AND indexname = 'audit_log_created_at_id_desc_idx'`,
  );
  assert.equal(index.rows.length, 1);
  assert.match(index.rows[0]?.indexdef ?? '', /\(created_at DESC, id DESC\)$/);

  useActor(null);
  let response = await fetch(auditOrigin);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: 'Not logged in' });

  useActor(2);
  response = await fetch(auditOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: 'Admins only' });

  useActor(1);
  response = await fetch(auditOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: [] });

  const { audit } = await import('../../lib/audit.ts');
  const logInfo = t.mock.method(console, 'info', () => undefined);
  await audit(1, 'login.succeeded');
  await audit(null, 'login.failed');
  assert.equal(
    logInfo.mock.callCount(),
    0,
    'Persisted audit events do not use the old console sink',
  );
  await db.query("UPDATE audit_log SET created_at = '2026-12-16T10:00:00Z'");

  response = await fetch(auditOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = (await response.json()) as {
    data: Array<{ id: number; actorUsername: string | null; event: string; createdAt: string }>;
  };
  assert.deepEqual(
    body.data.map(({ actorUsername, event }) => ({ actorUsername, event })),
    [
      { actorUsername: null, event: 'login.failed' },
      { actorUsername: 'staff', event: 'login.succeeded' },
    ],
  );
  assert.ok(body.data.every((entry) => entry.createdAt === '2026-12-16T10:00:00.000Z'));

  await db.query(
    `INSERT INTO audit_log (actor_id, event, created_at)
     SELECT NULL, 'flood-' || value, '2026-12-17T00:00:00Z'::timestamptz + value * interval '1 second'
     FROM generate_series(1, $1) AS value`,
    [AUDIT_LOG_ENTRY_LIMIT + 2],
  );
  response = await fetch(auditOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 200);
  const limited = (await response.json()) as { data: Array<{ event: string }> };
  assert.equal(limited.data.length, AUDIT_LOG_ENTRY_LIMIT);
  assert.equal(limited.data[0]?.event, `flood-${AUDIT_LOG_ENTRY_LIMIT + 2}`);
  assert.equal(limited.data.at(-1)?.event, 'flood-3');

  const logError = t.mock.method(console, 'error', () => {
    throw new Error('Error logger unavailable in test');
  });
  await db.query('ALTER TABLE audit_log RENAME TO unavailable_audit_log');
  try {
    await assert.doesNotReject(audit(1, 'logout'));
    assert.equal(logError.mock.callCount(), 1);
  } finally {
    await db.query('ALTER TABLE unavailable_audit_log RENAME TO audit_log');
  }
});

test('admin replies through the inbox and the customer sees the staff response', async () => {
  const adminLogin = await login('staff', 'admin');
  assert.equal(adminLogin.response.status, 200);
  const customerLogin = await login('dana.k', 'customer');
  assert.equal(customerLogin.response.status, 200);

  const inbox = await fetch(ticketsOrigin, { headers: { Cookie: adminLogin.cookie } });
  assert.equal(inbox.status, 200);
  const inboxJson = (await inbox.json()) as { data: AdminTicket[] };
  assert.ok(inboxJson.data.some((ticket) => ticket.id === 21));

  const adminThread = await fetch(`${apiOrigin}/tickets/21`, {
    headers: { Cookie: adminLogin.cookie },
  });
  assert.equal(adminThread.status, 200);
  assert.equal(adminThread.headers.get('cache-control'), 'private, no-store');

  const reply = await fetch(`${apiOrigin}/tickets/21/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: adminLogin.cookie },
    body: JSON.stringify({ body: 'Reply from the admin inbox' }),
  });
  assert.equal(reply.status, 201);

  const customerThread = await fetch(`${apiOrigin}/tickets/21`, {
    headers: { Cookie: customerLogin.cookie },
  });
  assert.equal(customerThread.status, 200);
  assert.equal(customerThread.headers.get('cache-control'), 'private, no-store');
  const customerJson = (await customerThread.json()) as {
    data: { messages: Array<{ body: string; isStaff: boolean }> };
  };
  const latestMessage = customerJson.data.messages.at(-1);
  assert.deepEqual(
    { body: latestMessage?.body, isStaff: latestMessage?.isStaff },
    {
      body: 'Reply from the admin inbox',
      isStaff: true,
    },
  );
});

test('support inbox returns an empty array when no customer tickets remain', async () => {
  useActor(1);
  await db.query('DELETE FROM ticket_messages');
  await db.query('DELETE FROM tickets');
  const response = await fetch(ticketsOrigin, { headers: { Cookie: currentCookie } });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { data: [] });
});

async function login(username: string, portal: 'customer' | 'admin') {
  const response = await fetch(`${apiOrigin}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: testPassword, remember: false, portal }),
  });
  const cookie = response.headers.get('set-cookie')?.split(';', 1)[0] ?? '';
  return { response, cookie };
}

test('real auth flow enforces permissions, searches, logs out and expires sessions', async () => {
  const customerLogin = await login('dana.k', 'customer');
  assert.equal(customerLogin.response.status, 200);
  assert.notEqual(customerLogin.cookie, '');
  assert.equal((await fetch(origin, { headers: { Cookie: customerLogin.cookie } })).status, 403);

  const adminLogin = await login('staff', 'admin');
  assert.equal(adminLogin.response.status, 200);
  assert.notEqual(adminLogin.cookie, '');
  const searchResponse = await fetch(`${origin}?q=dana`, {
    headers: { Cookie: adminLogin.cookie },
  });
  assert.equal(searchResponse.status, 200);
  const searchJson = (await searchResponse.json()) as { data: Customer[] };
  assert.deepEqual(
    searchJson.data.map(({ id }) => id),
    [2],
  );

  const logoutResponse = await fetch(`${apiOrigin}/auth/logout`, {
    method: 'POST',
    headers: { Cookie: adminLogin.cookie },
  });
  assert.equal(logoutResponse.status, 204);
  assert.equal((await fetch(origin, { headers: { Cookie: adminLogin.cookie } })).status, 401);

  const expiringLogin = await login('staff', 'admin');
  assert.equal(expiringLogin.response.status, 200);
  const expiringSessionId = expiringLogin.cookie.slice(expiringLogin.cookie.indexOf('=') + 1);
  await db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id = $1`, [
    expiringSessionId,
  ]);
  assert.equal((await fetch(origin, { headers: { Cookie: expiringLogin.cookie } })).status, 401);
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
