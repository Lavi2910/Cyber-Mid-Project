import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import type { TestContext } from 'node:test';
import pg from 'pg';
import { SESSION_COOKIE_NAME, SESSION_ID_BYTES } from '../../constants.ts';

const DANA = 100245;
const YOAV = 100317;
const ADMIN = 100001;
const LOCKED = 100688;
const password = randomUUID();
const DANA_PROFILE = {
  username: 'dana.k',
  displayName: 'Dana Katz',
  email: 'dana@example.test',
  phone: '100',
  address: null,
};
const YOAV_PROFILE = {
  ...DANA_PROFILE,
  username: 'yoav.l',
  displayName: 'Yoav Levi',
  email: 'yoav@example.test',
  phone: '200',
};
const ADMIN_PROFILE = {
  ...DANA_PROFILE,
  username: 'admin',
  displayName: 'Site Administrator',
  email: 'admin@example.test',
  phone: '300',
};
const INVALID_UPDATE = 'Invalid profile update';
const CONTACTS = { email: 'Dana@Example.com', phone: '+972 (54) 123-4567', address: '1 Main St.' };

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');
const schema = `cmp16_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
let schemaCreated = false;
let appDb: pg.Pool | undefined;
let appServer: Server | undefined;
let profileUrl: string;
const cookies = new Map<number, string>();
let cookie: string | undefined;

function setActor(id: number | null): void {
  cookie = id === null ? undefined : cookies.get(id);
  if (id !== null) assert.ok(cookie);
}

before(async () => {
  // Use the installed extension without exposing application tables on the search path.
  const {
    rows: [extension],
  } = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace
     FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pgcrypto'`,
  );
  assert.ok(extension, 'The test database must already have pgcrypto');
  await control.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  await control.query(`
    CREATE FUNCTION "${schema}".crypt(text, text) RETURNS text
    LANGUAGE sql AS $$ SELECT ${extension.namespace}.crypt($1, $2) $$;
    CREATE FUNCTION "${schema}".gen_salt(text, integer) RETURNS text
    LANGUAGE sql AS $$ SELECT ${extension.namespace}.gen_salt($1, $2) $$;
  `);
  const isolated = new URL(databaseUrl);
  isolated.searchParams.set('options', `-csearch_path=${schema} -cstatement_timeout=10000`);
  process.env.DATABASE_URL = isolated.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';
  ({ db: appDb } = await import('../../lib/db.ts'));
  for (const name of [
    '001_users.sql',
    '002_sessions.sql',
    '008_tickets.sql',
    '009_audit_log.sql',
  ]) {
    const migration = new URL(`../../../../db/migrations/${name}`, import.meta.url);
    await appDb.query(await readFile(migration, 'utf8'));
  }

  const { app } = await import('../../app.ts');
  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  profileUrl = `http://127.0.0.1:${address.port}/api/profile`;
});

beforeEach(async () => {
  cookies.clear();
  await pool().query('DELETE FROM audit_log');
  await pool().query('DELETE FROM users');
  await pool().query(
    `INSERT INTO users (id, username, display_name, email, phone, password_hash, role)
     SELECT id, username, name, email, phone, crypt($1, gen_salt('bf', 4)), role
     FROM (VALUES ($2::integer, $3::text, $4::text, $5::text, $6::text, 'customer'),
                  ($7, $8, $9, $10, $11, 'customer'),
                  ($12, $13, $14, $15, $16, 'admin'),
                  ($17, 'locked.fixture', 'Locked Fixture', 'locked@example.test', '400', 'customer'))
       AS fixtures(id, username, name, email, phone, role)`,
    [
      password,
      ...[
        DANA,
        DANA_PROFILE.username,
        DANA_PROFILE.displayName,
        DANA_PROFILE.email,
        DANA_PROFILE.phone,
      ],
      ...[
        YOAV,
        YOAV_PROFILE.username,
        YOAV_PROFILE.displayName,
        YOAV_PROFILE.email,
        YOAV_PROFILE.phone,
      ],
      ...[
        ADMIN,
        ADMIN_PROFILE.username,
        ADMIN_PROFILE.displayName,
        ADMIN_PROFILE.email,
        ADMIN_PROFILE.phone,
      ],
      LOCKED,
    ],
  );
  await login(DANA, DANA_PROFILE.username, 'customer');
  setActor(DANA);
});

after(async () => {
  try {
    const server = appServer;
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    }
  } finally {
    try {
      await appDb?.end();
    } finally {
      try {
        if (schemaCreated) await control.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        await control.end();
        process.env.DATABASE_URL = databaseUrl;
      }
    }
  }
});

function pool(): pg.Pool {
  assert.ok(appDb);
  return appDb;
}

function watchAudit(t: TestContext) {
  const db = pool();
  const query = db.query.bind(db);
  const entries: Array<{ actorId: number | null; event: string }> = [];
  t.mock.method(db, 'query', async (text: string, values?: unknown[]) => {
    const result = await query(text, values);
    if (text.startsWith('INSERT INTO audit_log') && values) {
      entries.push({ actorId: values[0] as number | null, event: values[1] as string });
    }
    return result;
  });
  return () => entries;
}

function request(query = '', init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (cookie) headers.set('Cookie', cookie);
  return fetch(profileUrl + query, { signal: AbortSignal.timeout(5000), ...init, headers });
}

async function login(id: number, username: string, portal: 'customer' | 'admin'): Promise<string> {
  const response = await fetch(new URL('/api/auth/login', profileUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, portal }),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  await response.json();
  const issued = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(issued && issued.startsWith(`${SESSION_COOKIE_NAME}=`));
  cookies.set(id, issued);
  return issued;
}

function patchJson(body?: string, query = ''): Promise<Response> {
  return request(query, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
}

function patch(body: unknown, query = ''): Promise<Response> {
  return patchJson(JSON.stringify(body), query);
}

async function expectJson(response: Response, status: number, expected: object): Promise<void> {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/);
  assert.deepEqual(await response.json(), expected);
}

async function expectSaved(response: Response, expected: object): Promise<void> {
  await expectJson(response, 200, { data: expected });
  await expectJson(await request(), 200, { data: expected });
}

test('GET returns exactly the five public fields, with null for an unset address', async (t) => {
  const audited = watchAudit(t);
  await expectJson(await request(), 200, { data: DANA_PROFILE });
  assert.equal(audited().length, 0);
});

test('full and partial saves normalize only supplied fields and match subsequent GETs', async () => {
  const full = {
    ...DANA_PROFILE,
    ...CONTACTS,
    displayName: "Dana  O'Katz",
    address: '1  Main St., Apt. 4',
  };
  await expectSaved(
    await patch({
      displayName: `  ${full.displayName}  `,
      email: `  ${full.email}  `,
      phone: `  ${full.phone}  `,
      address: `  ${full.address}  `,
    }),
    full,
  );
  await expectSaved(await patch({ phone: '123.456' }), { ...full, phone: '123.456' });
});

test('explicit null, empty text and valid whitespace clear the address only', async () => {
  await expectSaved(await patch(CONTACTS), { ...DANA_PROFILE, ...CONTACTS });
  for (const address of [null, '', ' \u00a0 ']) {
    await expectSaved(await patch({ address }), { ...DANA_PROFILE, ...CONTACTS, address: null });
  }
});

test('rejects clearing the required email or phone', async (t) => {
  const audited = watchAudit(t);
  for (const field of ['email', 'phone']) {
    for (const value of [null, '', ' \u00a0 ']) {
      await expectJson(await patch({ [field]: value }), 400, { error: INVALID_UPDATE });
    }
  }
  await expectJson(await request(), 200, { data: DANA_PROFILE });
  assert.equal(audited().length, 0);
});

test('concurrent disjoint writes both persist', async () => {
  const responses = await Promise.all([patch({ email: CONTACTS.email }), patch({ phone: '123' })]);
  for (const [index, response] of responses.entries()) {
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const { data } = await response.json();
    if (index === 0) assert.equal(data.email, CONTACTS.email);
    else assert.equal(data.phone, '123');
  }
  await expectJson(await request(), 200, {
    data: { ...DANA_PROFILE, email: CONTACTS.email, phone: '123' },
  });
});

test('accepts exact limits after trim, counts Unicode code points and rejects one over', async () => {
  const limits = {
    displayName: '😀'.repeat(100),
    email: `${'é'.repeat(242)}@Example.com`,
    phone: '1'.repeat(32),
    address: '𐐀'.repeat(500),
  };
  const padded = Object.fromEntries(
    Object.entries(limits).map(([field, value]) => [field, ` ${value} `]),
  );
  await expectSaved(await patch(padded), { ...DANA_PROFILE, ...limits });
  for (const [field, value] of Object.entries(limits)) {
    await expectJson(await patch({ [field]: `1${value}` }), 400, { error: INVALID_UPDATE });
  }
  await expectJson(await request(), 200, { data: { ...DANA_PROFILE, ...limits } });
});

test('rejects controls before trim and rejects unpaired Unicode surrogates', async () => {
  const text = ['\0', ' \t ', ' \n ', '\r', '\x1f', '\x7f', '\x85', '\x9f', '\ud800', '\udfff'];
  for (const field of ['displayName', 'email', 'phone', 'address']) {
    for (const value of text) {
      await expectJson(await patch({ [field]: value }), 400, { error: INVALID_UPDATE });
    }
  }
});

test('rejects Unicode line and paragraph separators anywhere in a raw field', async () => {
  const original = { ...DANA_PROFILE, ...CONTACTS };
  await expectSaved(await patch(CONTACTS), original);

  for (const separator of ['\u2028', '\u2029']) {
    for (const [field, value] of Object.entries({ displayName: 'Dana', ...CONTACTS })) {
      const middle = Math.floor(value.length / 2);
      for (const input of [
        separator + value,
        value.slice(0, middle) + separator + value.slice(middle),
        value + separator,
      ]) {
        await expectJson(await patch({ [field]: input }), 400, { error: INVALID_UPDATE });
      }
      if (field !== 'displayName') {
        await expectJson(await patch({ [field]: ' ' + separator + ' ' }), 400, {
          error: INVALID_UPDATE,
        });
      }
    }
  }

  await expectJson(await request(), 200, { data: original });
});

test('rejects invalid body shapes, field types, unknown properties and invalid formats', async () => {
  await expectJson(await patchJson(), 400, { error: INVALID_UPDATE });
  await expectJson(
    await request('', {
      method: 'PATCH',
      headers: { 'Content-Type': 'text/plain' },
      body: '{"phone":"123"}',
    }),
    400,
    { error: INVALID_UPDATE },
  );
  for (const body of [
    null,
    1,
    true,
    'Dana',
    [],
    [{}],
    {},
    { nickname: 'Dana' },
    { displayName: null },
    { displayName: '   ' },
    { displayName: ['Dana'] },
    { email: 5 },
    { phone: true },
    { address: { line: '123' } },
    { email: '@example.com' },
    { email: 'a@@example.com' },
    { email: 'a b@example.com' },
    { email: 'a@localhost' },
    { email: 'a@example..com' },
    { email: 'a@-example.com' },
    { email: 'a@example-.com' },
    { email: 'a@example.com.' },
    { email: 'a@bad_label.com' },
    { email: `a@${'a'.repeat(64)}.com` },
    { phone: '++123' },
    { phone: '12+3' },
    { phone: '+( - )' },
    { phone: '123x456' },
    { phone: '１２３' },
  ]) {
    await expectJson(await patch(body), 400, { error: INVALID_UPDATE });
  }
  await expectJson(await patchJson('{"__proto__":{"displayName":"Dana"}}'), 400, {
    error: INVALID_UPDATE,
  });
});

test('rejects the whole PATCH when one field is invalid and preserves omitted legacy values', async (t) => {
  const audited = watchAudit(t);
  const original = { ...DANA_PROFILE, email: 'legacy email' };
  await pool().query('UPDATE users SET email = $2 WHERE id = $1', [DANA, original.email]);
  await expectJson(await patch({ displayName: 'Do not save', phone: 'no digits' }), 400, {
    error: INVALID_UPDATE,
  });
  await expectJson(await request(), 200, { data: original });
  assert.equal(audited().length, 0);
  await expectSaved(await patch({ address: CONTACTS.address }), {
    ...original,
    address: CONTACTS.address,
  });
});

test('query selectors cannot override ownership even for an admin, and privileged keys are rejected', async (t) => {
  await login(YOAV, YOAV_PROFILE.username, 'customer');
  await login(ADMIN, ADMIN_PROFILE.username, 'admin');
  const audited = watchAudit(t);
  const immutable = 'SELECT id, username, role, status, password_hash FROM users ORDER BY id';
  const { rows: before } = await pool().query(immutable);
  for (const [actor, target, profile] of [
    [DANA, YOAV, DANA_PROFILE],
    [YOAV, ADMIN, YOAV_PROFILE],
    [ADMIN, DANA, ADMIN_PROFILE],
  ] as const) {
    setActor(actor);
    const query = `?id=${target}&userId=${target}`;
    await expectJson(await request(query), 200, { data: profile });
    await expectJson(await patch({ address: `Actor ${actor}` }, query), 200, {
      data: { ...profile, address: `Actor ${actor}` },
    });
    for (const key of [
      'id',
      'userId',
      'username',
      'role',
      'status',
      'passwordHash',
      'password_hash',
    ]) {
      await expectJson(await patch({ [key]: target, phone: '123' }), 400, {
        error: INVALID_UPDATE,
      });
    }
  }
  setActor(DANA);
  await expectJson(await request(), 200, { data: { ...DANA_PROFILE, address: `Actor ${DANA}` } });
  assert.deepEqual((await pool().query(immutable)).rows, before);
  assert.deepEqual(
    audited(),
    [DANA, YOAV, ADMIN].map((actorId) => ({ actorId, event: 'user.updated' })),
  );
});

test('conditional GET returns current full data and does not bypass missing or invalid actors', async () => {
  const headers = {
    'If-None-Match': '*',
    'If-Modified-Since': 'Mon, 01 Jan 2046 00:00:00 GMT',
  };
  await expectJson(await request('', { headers }), 200, { data: DANA_PROFILE });
  const saved = { ...DANA_PROFILE, phone: CONTACTS.phone };
  await expectJson(await patch({ phone: CONTACTS.phone }), 200, { data: saved });
  await expectJson(await request('', { headers }), 200, { data: saved });
  for (const invalidCookie of [
    undefined,
    `${SESSION_COOKIE_NAME}=${'0'.repeat(SESSION_ID_BYTES * 2)}`,
  ]) {
    cookie = invalidCookie;
    await expectJson(await request('', { headers }), 401, { error: 'Not logged in' });
    await expectJson(await patch({ phone: '123' }), 401, { error: 'Not logged in' });
  }
});

test('expired, revoked and locked-user sessions fail both methods without writing or auditing', async (t) => {
  const expired = cookies.get(DANA);
  const revoked = await login(YOAV, YOAV_PROFILE.username, 'customer');
  const locked = await login(LOCKED, 'locked.fixture', 'customer');
  assert.ok(expired);
  await pool().query('UPDATE sessions SET expires_at = now() WHERE user_id = $1', [DANA]);
  const logout = await fetch(new URL('/api/auth/logout', profileUrl), {
    method: 'POST',
    headers: { Cookie: revoked },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(logout.status, 204);
  await pool().query("UPDATE users SET status = 'locked' WHERE id = $1", [LOCKED]);
  const snapshot = 'SELECT id, phone FROM users ORDER BY id';
  const { rows: before } = await pool().query(snapshot);
  const audited = watchAudit(t);
  for (const invalidCookie of [expired, revoked, locked]) {
    cookie = invalidCookie;
    await expectJson(await request(), 401, { error: 'Not logged in' });
    await expectJson(await patch({ phone: '123' }), 401, { error: 'Not logged in' });
  }
  assert.deepEqual((await pool().query(snapshot)).rows, before);
  assert.equal(audited().length, 0);
});

test('a profile removed after authentication returns private 404s and does not audit', async (t) => {
  await login(YOAV, YOAV_PROFILE.username, 'customer');
  const db = pool();
  const query = db.query.bind(db);
  const auditEntries: Array<{ actorId: number | null; event: string }> = [];
  t.mock.method(db, 'query', async (text: string, values: unknown[]) => {
    const result = await query(text, values);
    if (text.startsWith('INSERT INTO audit_log')) {
      auditEntries.push({ actorId: values[0] as number | null, event: values[1] as string });
    }
    if (text.includes('FROM sessions') && result.rows[0]) {
      await query('DELETE FROM audit_log WHERE actor_id = $1', [result.rows[0].id]);
      await query('DELETE FROM users WHERE id = $1', [result.rows[0].id]);
    }
    return result;
  });
  await expectJson(await request(), 404, { error: 'Profile not found' });
  setActor(YOAV);
  await expectJson(await patch({ phone: '123' }), 404, { error: 'Profile not found' });
  assert.equal(auditEntries.length, 0);
});

test('unchanged valid PATCH updates once and audits exactly once after the write', async (t) => {
  const db = pool();
  const query = db.query.bind(db);
  const completedUpdates: string[] = [];
  const auditOrder: number[] = [];
  const auditEntries: Array<{ actorId: number | null; event: string }> = [];
  const spy = t.mock.method(db, 'query', async (text: string, values: unknown[]) => {
    const result = await query(text, values);
    if (text.startsWith('UPDATE users')) completedUpdates.push(text);
    if (text.startsWith('INSERT INTO audit_log')) {
      auditOrder.push(completedUpdates.length);
      auditEntries.push({ actorId: values[0] as number | null, event: values[1] as string });
    }
    return result;
  });
  await expectJson(await patch({ displayName: ' Dana Katz ' }), 200, { data: DANA_PROFILE });
  assert.equal(spy.mock.callCount(), 3, 'one auth query, one profile UPDATE and one audit INSERT');
  assert.match(String(spy.mock.calls[0].arguments[0]), /FROM sessions/);
  assert.match(String(spy.mock.calls[2].arguments[0]), /^INSERT INTO audit_log /);
  assert.equal(completedUpdates.length, 1);
  assert.match(
    completedUpdates[0],
    /^UPDATE users SET display_name = \$2 WHERE id = \$1 RETURNING /,
  );
  assert.deepEqual(auditOrder, [1]);
  assert.deepEqual(auditEntries, [{ actorId: DANA, event: 'user.updated' }]);
});

test('an unavailable audit sink does not change a successful response or undo a save', async (t) => {
  const logError = t.mock.method(console, 'error', () => undefined);
  await pool().query('ALTER TABLE audit_log RENAME TO unavailable_audit_log');
  try {
    await expectSaved(await patch({ phone: '123' }), { ...DANA_PROFILE, phone: '123' });
    assert.equal(logError.mock.callCount(), 1);
  } finally {
    await pool().query('ALTER TABLE unavailable_audit_log RENAME TO audit_log');
  }
});

test('database failures return generic private errors without auditing or saving', async (t) => {
  const audited = watchAudit(t);
  t.mock.method(console, 'error', () => undefined);
  await pool().query('ALTER TABLE users RENAME COLUMN email TO hidden_email');
  try {
    const error = { error: 'Something went wrong' };
    await expectJson(await request(), 500, error);
    await expectJson(await patch({ phone: '123' }), 500, error);
    assert.equal(audited().length, 0);
  } finally {
    await pool().query('ALTER TABLE users RENAME COLUMN hidden_email TO email');
  }
  await expectJson(await request(), 200, { data: DANA_PROFILE });
});

test('malformed JSON retains the shared parser error and no-store header', async (t) => {
  const audited = watchAudit(t);
  for (const actor of [DANA, null]) {
    setActor(actor);
    await expectJson(await patchJson('{"phone":'), 400, { error: 'Invalid JSON' });
  }
  assert.equal(audited().length, 0);
});

test('only profile PATCH accepts JSON scalars at the parsing stage', async () => {
  await expectJson(await patchJson('null'), 400, { error: INVALID_UPDATE });
  const response = await fetch(new URL('/api/tickets', profileUrl), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'Invalid JSON' });
});
