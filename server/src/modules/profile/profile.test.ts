import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import pg from 'pg';

const DANA = 100245;
const YOAV = 100317;
const ADMIN = 100001;
const DANA_PROFILE = {
  username: 'dana.k',
  displayName: 'Dana Katz',
  email: null,
  phone: null,
  address: null,
};
const YOAV_PROFILE = { ...DANA_PROFILE, username: 'yoav.l', displayName: 'Yoav Levi' };
const ADMIN_PROFILE = { ...DANA_PROFILE, username: 'admin', displayName: 'Site Administrator' };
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
let setActor: (id: number | null) => void;

before(async () => {
  // Use the installed extension without exposing application tables on the search path.
  const extension = await control.query("SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto'");
  assert.equal(extension.rowCount, 1, 'The Compose database must already have pgcrypto');
  await control.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;
  const isolated = new URL(databaseUrl);
  isolated.searchParams.set('options', `-csearch_path=${schema} -cstatement_timeout=10000`);
  process.env.DATABASE_URL = isolated.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';
  ({ db: appDb } = await import('../../lib/db.ts'));
  const migration = new URL('../../../../db/migrations/001_auth.sql', import.meta.url);
  await appDb.query(await readFile(migration, 'utf8'));

  const { config } = await import('../../config.ts');
  const { app } = await import('../../app.ts');
  setActor = (id) => {
    config.devUserId = id;
  };
  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  profileUrl = `http://127.0.0.1:${address.port}/api/profile`;
});

beforeEach(async () => {
  await pool().query('DELETE FROM users');
  await pool().query(
    `INSERT INTO users (id, username, display_name, password_hash, role)
     VALUES ($1, $2, $3, 'fixture-hash', 'customer'),
            ($4, $5, $6, 'fixture-hash', 'customer'),
            ($7, $8, $9, 'fixture-hash', 'admin')`,
    [
      DANA,
      DANA_PROFILE.username,
      DANA_PROFILE.displayName,
      YOAV,
      YOAV_PROFILE.username,
      YOAV_PROFILE.displayName,
      ADMIN,
      ADMIN_PROFILE.username,
      ADMIN_PROFILE.displayName,
    ],
  );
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

function request(query = '', init?: RequestInit): Promise<Response> {
  return fetch(profileUrl + query, { signal: AbortSignal.timeout(5000), ...init });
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

test('GET returns exactly the five public fields, with null for unset contacts', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  await expectJson(await request(), 200, { data: DANA_PROFILE });
  assert.equal(audit.mock.callCount(), 0);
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

test('explicit null, empty text and valid whitespace clear contacts without changing name', async () => {
  await expectSaved(await patch(CONTACTS), { ...DANA_PROFILE, ...CONTACTS });
  await expectSaved(await patch({ email: null, phone: '', address: ' \u00a0 ' }), DANA_PROFILE);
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
  const audit = t.mock.method(console, 'info', () => undefined);
  const original = { ...DANA_PROFILE, email: 'legacy email' };
  await pool().query('UPDATE users SET email = $2 WHERE id = $1', [DANA, original.email]);
  await expectJson(await patch({ displayName: 'Do not save', phone: 'no digits' }), 400, {
    error: INVALID_UPDATE,
  });
  await expectJson(await request(), 200, { data: original });
  assert.equal(audit.mock.callCount(), 0);
  await expectSaved(await patch({ address: CONTACTS.address }), {
    ...original,
    address: CONTACTS.address,
  });
});

test('query selectors cannot override ownership even for an admin, and privileged keys are rejected', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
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
    audit.mock.calls.map(({ arguments: args }) => args),
    [DANA, YOAV, ADMIN].map((actorId) => ['[audit]', { actorId, event: 'user.updated' }]),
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
  for (const actor of [null, 0, 2_147_483_647]) {
    setActor(actor);
    await expectJson(await request('', { headers }), 401, { error: 'Not logged in' });
    await expectJson(await patch({ phone: '123' }), 401, { error: 'Not logged in' });
  }
});

test('a profile removed after authentication returns private 404s and does not audit', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const db = pool();
  const query = db.query.bind(db);
  t.mock.method(db, 'query', async (text: string, values: unknown[]) => {
    const result = await query(text, values);
    if (text.startsWith('SELECT id, username')) {
      await query('DELETE FROM users WHERE id = $1', values);
    }
    return result;
  });
  await expectJson(await request(), 404, { error: 'Profile not found' });
  setActor(YOAV);
  await expectJson(await patch({ phone: '123' }), 404, { error: 'Profile not found' });
  assert.equal(audit.mock.callCount(), 0);
});

test('unchanged valid PATCH updates once and audits exactly once after the write', async (t) => {
  const db = pool();
  const query = db.query.bind(db);
  const completedUpdates: string[] = [];
  const spy = t.mock.method(db, 'query', async (text: string, values: unknown[]) => {
    const result = await query(text, values);
    if (text.startsWith('UPDATE users')) completedUpdates.push(text);
    return result;
  });
  const auditOrder: number[] = [];
  const audit = t.mock.method(console, 'info', () => {
    auditOrder.push(completedUpdates.length);
  });
  await expectJson(await patch({ displayName: ' Dana Katz ' }), 200, { data: DANA_PROFILE });
  assert.equal(spy.mock.callCount(), 2, 'one auth query and one profile UPDATE');
  assert.equal(completedUpdates.length, 1);
  assert.match(
    completedUpdates[0],
    /^UPDATE users SET display_name = \$2 WHERE id = \$1 RETURNING /,
  );
  assert.deepEqual(auditOrder, [1]);
  assert.deepEqual(audit.mock.calls[0].arguments, [
    '[audit]',
    { actorId: DANA, event: 'user.updated' },
  ]);
});

test('an unavailable audit sink does not change a successful response or undo a save', async (t) => {
  const audit = t.mock.method(console, 'info', () => {
    throw new Error('Audit sink unavailable in test');
  });
  await expectSaved(await patch({ phone: '123' }), { ...DANA_PROFILE, phone: '123' });
  assert.equal(audit.mock.callCount(), 1);
});

test('database failures return generic private errors without auditing or saving', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  t.mock.method(console, 'error', () => undefined);
  await pool().query('ALTER TABLE users RENAME COLUMN email TO hidden_email');
  try {
    const error = { error: 'Something went wrong' };
    await expectJson(await request(), 500, error);
    await expectJson(await patch({ phone: '123' }), 500, error);
    assert.equal(audit.mock.callCount(), 0);
  } finally {
    await pool().query('ALTER TABLE users RENAME COLUMN hidden_email TO email');
  }
  await expectJson(await request(), 200, { data: DANA_PROFILE });
});

test('malformed JSON retains the shared parser error and no-store header', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  for (const actor of [DANA, null]) {
    setActor(actor);
    await expectJson(await patchJson('{"phone":'), 400, { error: 'Invalid JSON' });
  }
  assert.equal(audit.mock.callCount(), 0);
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
