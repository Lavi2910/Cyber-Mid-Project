import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';

const CUSTOMER = 31001;
const ADMIN = 31002;
const OTHER_CUSTOMER = 31003;
const ORIGINAL = 'old';
const REPLACEMENT = 'abcd';
const INVALID = 'Invalid password change';
const WRONG = 'Current password is incorrect';
const LOOPBACK = '127.0.0.1';
const CLIENT_ORIGIN = `http://${LOOPBACK}`;
const AUDIT_CALL = ['[audit]', { actorId: CUSTOMER, event: 'password.changed' }];
const CREDENTIAL_MARKER = 'fictional-credential-marker';

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');
const schema = `cmp17_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
const previousEnvironment = {
  DATABASE_URL: databaseUrl,
  PORT: process.env.PORT,
  CLIENT_ORIGIN: process.env.CLIENT_ORIGIN,
};
let schemaCreated = false;
let appDb: pg.Pool | undefined;
let server: Server | undefined;
let origin: string;
let cookie: string | undefined;

before(async () => {
  const extension = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace
     FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pgcrypto'`,
  );
  const namespace = extension.rows[0]?.namespace;
  assert.ok(namespace, 'The database must already have pgcrypto');
  await control.query(`CREATE SCHEMA "${schema}"`);
  schemaCreated = true;

  const isolated = new URL(databaseUrl);
  isolated.searchParams.set('application_name', schema);
  isolated.searchParams.set('options', `-csearch_path=${schema} -cstatement_timeout=10000`);
  process.env.DATABASE_URL = isolated.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = CLIENT_ORIGIN;
  ({ db: appDb } = await import('../../lib/db.ts'));

  const migration = new URL('../../../../db/migrations/001_auth.sql', import.meta.url);
  await appDb.query(await readFile(migration, 'utf8'));
  // Quote the catalog namespace on the server, without adding it to the fixture search path.
  await appDb.query(`
    CREATE FUNCTION crypt(text, text) RETURNS text
    LANGUAGE sql SECURITY INVOKER RETURN ${namespace}.crypt($1, $2);
    CREATE FUNCTION gen_salt(text, integer) RETURNS text
    LANGUAGE sql SECURITY INVOKER RETURN ${namespace}.gen_salt($1, $2);
  `);
  const isolation = await appDb.query(`
    SELECT current_setting('search_path') AS path, n.nspname AS users_schema
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.oid = to_regclass('users')
  `);
  assert.deepEqual(isolation.rows, [{ path: schema, users_schema: schema }]);

  const logging = await appDb.query<{ normal: boolean; errors: boolean; audit: boolean }>(`
    SELECT
      (current_setting('log_parameter_max_length') = '0'
       OR (current_setting('log_statement') IN ('none', 'ddl')
           AND current_setting('log_min_duration_statement') = '-1'
           AND current_setting('log_min_duration_sample') = '-1'
           AND current_setting('log_transaction_sample_rate') = '0')) AS normal,
      current_setting('log_parameter_max_length_on_error') = '0' AS errors,
      COALESCE(current_setting('pgaudit.log_parameter', true), 'off') = 'off' AS audit
  `);
  assert.deepEqual(logging.rows, [{ normal: true, errors: true, audit: true }]);

  const verifier = await appDb.query(
    "SELECT crypt($1, hash) = hash AS matches FROM (SELECT crypt($1, gen_salt('bf', 10)) AS hash) fixture",
    [ORIGINAL],
  );
  assert.deepEqual(verifier.rows, [{ matches: true }]);

  const { app } = await import('../../app.ts');
  server = createServer((req, res) => {
    // A pre-decoded stream forces an unexpected raw-body error in this fixture only.
    if (req.headers['x-fixture-stream-error'] === '1') req.setEncoding('utf8');
    if (req.headers['x-fixture-cookie-error'] === '1') {
      Object.defineProperty(req, 'cookies', {
        set() {
          throw Object.assign(new Error(CREDENTIAL_MARKER), { token: req.headers.cookie });
        },
      });
    }
    app(req, res);
  });
  const listening = once(server, 'listening');
  server.listen(0, LOOPBACK);
  await listening;
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  origin = `${CLIENT_ORIGIN}:${address.port}`;
});

beforeEach(async () => {
  await pool().query('DELETE FROM users');
  await pool().query(
    `INSERT INTO users (id, username, display_name, password_hash, role)
     VALUES ($1, 'fixture-owner', 'Fixture Owner', crypt($4, gen_salt('bf', 10)), 'customer'),
            ($2, 'fixture-admin', 'Fixture Admin', crypt($4, gen_salt('bf', 10)), 'admin'),
            ($3, 'fixture-other', 'Fixture Other', crypt($4, gen_salt('bf', 10)), 'customer')`,
    [CUSTOMER, ADMIN, OTHER_CUSTOMER, ORIGINAL],
  );
  cookie = await session();
});

after(async () => {
  try {
    if (server?.listening) {
      const closed = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await closed;
    }
  } finally {
    try {
      await appDb?.end();
    } finally {
      try {
        if (schemaCreated) await control.query(`DROP SCHEMA "${schema}" CASCADE`);
      } finally {
        try {
          await control.end();
        } finally {
          for (const [key, value] of Object.entries(previousEnvironment)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }
      }
    }
  }
});

function pool(): pg.Pool {
  assert.ok(appDb);
  return appDb;
}

function login(
  password: string,
  username = 'fixture-owner',
  portal = 'customer',
): Promise<Response> {
  return fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, portal }),
    signal: AbortSignal.timeout(5000),
  });
}

async function session(password = ORIGINAL, username?: string, portal?: string): Promise<string> {
  const response = await login(password, username, portal);
  assert.equal(response.status, 200);
  await response.json();
  const issued = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(issued && issued.startsWith('sid='), 'Expected a login-issued session cookie');
  return issued;
}

function sessionRequest(path: '/me' | '/logout', sid: string): Promise<Response> {
  return fetch(`${origin}/api/auth${path}`, {
    method: path === '/logout' ? 'POST' : 'GET',
    headers: { Cookie: sid },
    signal: AbortSignal.timeout(5000),
  });
}

function postRaw(
  body: string | undefined,
  headers: Record<string, string> = { 'Content-Type': 'application/json' },
  query = '',
  path = '/api/profile/password',
): Promise<Response> {
  return fetch(`${origin}${path}${query}`, {
    method: 'POST',
    body,
    headers: cookie ? { Cookie: cookie, ...headers } : headers,
    signal: AbortSignal.timeout(12000),
  });
}

function post(currentPassword: string, newPassword: string, query = ''): Promise<Response> {
  return postRaw(JSON.stringify({ currentPassword, newPassword }), undefined, query);
}

async function expectError(response: Response, status: number, error: string): Promise<void> {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/);
  assert.deepEqual(await response.json(), { error });
}

async function expectSuccess(response: Response): Promise<void> {
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal(await response.text(), '');
}

async function hash(actor = CUSTOMER): Promise<string> {
  const result = await pool().query<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [actor],
  );
  assert.ok(result.rows[0], 'Expected a fixture user');
  return result.rows[0].password_hash;
}

async function matches(password: string, actor = CUSTOMER): Promise<boolean> {
  const result = await pool().query<{ matches: boolean }>(
    'SELECT password_hash = crypt($2, password_hash) AS matches FROM users WHERE id = $1',
    [actor, password],
  );
  assert.ok(result.rows[0], 'Expected a fixture user');
  return result.rows[0].matches;
}

test('changes a short current password to four lowercase characters and audits the committed write', async (t) => {
  assert.ok(cookie);
  const submitting = cookie;
  const otherSession = await session();
  const snapshot = 'SELECT id, user_id, expires_at, created_at FROM sessions ORDER BY id';
  const beforeSessions = (await pool().query(snapshot)).rows;
  const usersSnapshot =
    "SELECT to_jsonb(users) - 'password_hash' AS public_row FROM users ORDER BY id";
  const beforeUsers = (await pool().query(usersSnapshot)).rows;
  const beforeHash = await hash();
  let seenAtAudit: Promise<boolean> | undefined;
  const audit = t.mock.method(console, 'info', () => {
    seenAtAudit = matches(REPLACEMENT);
  });

  await expectSuccess(
    await postRaw(JSON.stringify({ currentPassword: ORIGINAL, newPassword: REPLACEMENT }), {
      'Content-Type': 'application/json; charset=utf-8',
    }),
  );
  assert.notEqual(await hash(), beforeHash);
  assert.match(await hash(), /^\$2a\$10\$/);
  assert.equal(await matches(REPLACEMENT), true);
  assert.equal(await matches(ORIGINAL), false);
  assert.deepEqual(
    audit.mock.calls.map(({ arguments: args }) => args),
    [AUDIT_CALL],
  );
  assert.equal(await seenAtAudit, true);
  const afterSessions = (await pool().query(snapshot)).rows;
  assert.ok(
    JSON.stringify(afterSessions) === JSON.stringify(beforeSessions),
    'Session rows changed',
  );
  assert.deepEqual((await pool().query(usersSnapshot)).rows, beforeUsers);
  assert.equal((await sessionRequest('/me', submitting)).status, 200);
  assert.equal((await sessionRequest('/me', otherSession)).status, 200);
  assert.equal((await login(REPLACEMENT)).status, 200);
  assert.equal((await login(ORIGINAL)).status, 401);
});

test('same-password reuse changes the bcrypt salt each time', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  await expectSuccess(await post(ORIGINAL, REPLACEMENT));
  const first = await hash();
  await expectSuccess(await post(REPLACEMENT, REPLACEMENT));
  const second = await hash();
  assert.notEqual(first.slice(0, 29), second.slice(0, 29));
  assert.equal(await matches(REPLACEMENT), true);
  assert.equal(audit.mock.callCount(), 2);
});

test('validates Unicode by code points and enforces the 72-byte limit only on the new password', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const beforeHash = await hash();
  const exactLimit = '😀'.repeat(18);
  await expectError(await post(ORIGINAL, '😀'.repeat(3)), 400, INVALID);
  await expectError(await post(ORIGINAL, exactLimit + 'a'), 400, INVALID);
  assert.equal(await hash(), beforeHash);
  assert.equal(audit.mock.callCount(), 0);

  await expectSuccess(await post(ORIGINAL, '😀'.repeat(4)));
  await expectSuccess(await post('😀'.repeat(4), exactLimit));
  assert.equal(await matches(exactLimit), true);
});

test('preserves spaces, case, controls allowed by login, and Unicode representation', async (t) => {
  t.mock.method(console, 'info', () => undefined);
  const originalSpelling = '  \tÉaa\n ';
  await expectSuccess(await post(ORIGINAL, originalSpelling));
  for (const variant of [
    originalSpelling.trim(),
    originalSpelling.toLowerCase(),
    originalSpelling.normalize('NFD'),
  ]) {
    assert.equal(await matches(variant), false);
    await expectError(await post(variant, REPLACEMENT), 401, WRONG);
  }
  assert.equal(await matches(originalSpelling), true);
  await expectSuccess(await post(originalSpelling, REPLACEMENT));
});

test('retains the login verifier semantics for legacy current passwords beyond 72 bytes', async (t) => {
  t.mock.method(console, 'info', () => undefined);
  const legacy = 'é'.repeat(36) + 'legacy tail';
  await pool().query(
    "UPDATE users SET password_hash = crypt($2, gen_salt('bf', 10)) WHERE id = $1",
    [CUSTOMER, legacy],
  );
  assert.equal(await matches(legacy), true);
  assert.equal(await matches('é'.repeat(36)), true);
  cookie = await session(legacy);
  await expectSuccess(await post(legacy, REPLACEMENT));
  assert.equal(await matches(REPLACEMENT), true);
  assert.equal(await matches(legacy), false);
  assert.equal((await login(REPLACEMENT)).status, 200);
  assert.equal((await login(legacy)).status, 401);
});

test('rejects invalid body shapes, fields, and unsupported media without writing or auditing', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const beforeHash = await hash();
  const valid = { currentPassword: ORIGINAL, newPassword: REPLACEMENT };
  for (const body of [
    null,
    [],
    true,
    12,
    'typed',
    {},
    { currentPassword: ORIGINAL },
    { newPassword: REPLACEMENT },
    { ...valid, userId: ADMIN },
    { ...valid, role: 'admin' },
    { ...valid, username: 'fixture-admin' },
    { ...valid, passwordHash: CREDENTIAL_MARKER },
    { ...valid, confirmPassword: REPLACEMENT },
    { ...valid, newPassword: null },
    { ...valid, currentPassword: 1234 },
    { ...valid, newPassword: {} },
  ]) {
    await expectError(await postRaw(JSON.stringify(body)), 400, INVALID);
  }
  for (const invalid of ['', ' \t\n', 'abc\0d', 'abc\ud800', 'abc\udc00']) {
    await expectError(await post(invalid, REPLACEMENT), 400, INVALID);
    await expectError(await post(ORIGINAL, invalid), 400, INVALID);
  }
  await expectError(await postRaw(undefined), 400, INVALID);
  await expectError(
    await postRaw(JSON.stringify(valid), { 'Content-Type': 'text/plain' }),
    400,
    INVALID,
  );
  await expectError(
    await postRaw(JSON.stringify(valid), { 'Content-Type': 'application/json; charset=latin1' }),
    400,
    INVALID,
  );
  assert.equal(await hash(), beforeHash);
  assert.equal(audit.mock.callCount(), 0);
});

test('scopes JSON parser responses and the original body limit to the password POST', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const errors = t.mock.method(console, 'error', () => undefined);
  await expectError(
    await postRaw(`{"currentPassword":"${CREDENTIAL_MARKER}"`),
    400,
    'Invalid JSON',
  );
  await expectError(await post('a'.repeat(102400), REPLACEMENT), 400, INVALID);
  const patch = (body: string) =>
    fetch(`${origin}/api/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie ?? '' },
      body,
    });
  await expectError(await patch('null'), 400, 'Invalid profile update');
  await expectError(await patch('{'), 400, 'Invalid JSON');
  const elsewhere = await fetch(`${origin}/api/auth/me`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: 'null',
  });
  assert.equal(elsewhere.status, 400);
  assert.deepEqual(await elsewhere.json(), { error: 'Invalid JSON' });
  cookie = undefined;
  await expectError(await postRaw('{'), 400, 'Invalid JSON');
  assert.equal(await matches(ORIGINAL), true);
  assert.equal(audit.mock.callCount(), 0);
  assert.equal(errors.mock.callCount(), 0);
});

test('distinguishes invalid authentication from an authenticated password mismatch', async (t) => {
  assert.ok(cookie);
  const expired = cookie;
  const revoked = await session();
  const locked = await session(ORIGINAL, 'fixture-other');
  await pool().query('UPDATE sessions SET expires_at = now() WHERE id = $1', [expired.slice(4)]);
  assert.equal((await sessionRequest('/logout', revoked)).status, 204);
  await pool().query("UPDATE users SET status = 'locked' WHERE id = $1", [OTHER_CUSTOMER]);
  cookie = await session();
  const audit = t.mock.method(console, 'info', () => undefined);
  const beforeHash = await hash();
  await expectError(await post('wrong', REPLACEMENT), 401, WRONG);
  cookie = undefined;
  await expectError(await postRaw('null'), 401, 'Not logged in');
  for (const candidate of [undefined, `sid=${'0'.repeat(64)}`, expired, revoked, locked]) {
    cookie = candidate;
    await expectError(await post(ORIGINAL, REPLACEMENT), 401, 'Not logged in');
  }
  assert.equal(await hash(), beforeHash);
  assert.equal(audit.mock.callCount(), 0);
});

test('the password parser and intervening shared middleware both run before authentication', async (t) => {
  const { app } = await import('../../app.ts');
  const stack = app.router.stack;
  const sharedParserIndex = stack.findIndex((layer) => layer.name === 'jsonParser' && !layer.route);
  assert.notEqual(sharedParserIndex, -1, 'Expected the shared JSON parser');

  const order: string[] = [];
  let parsedBody: unknown;
  // Insert a probe where shared session middleware would run, without changing the app.
  app.use((req, _res, next) => {
    parsedBody = req.body;
    order.push('shared middleware');
    next();
  });
  const probe = stack.pop();
  assert.ok(probe);
  const probeIndex = sharedParserIndex + 1;
  stack.splice(probeIndex, 0, probe);
  t.after(() => {
    stack.splice(probeIndex, 1);
  });

  const db = pool();
  const query = db.query.bind(db);
  t.mock.method(db, 'query', (sql: string, values: unknown[]) => {
    if (sql.includes('FROM sessions')) order.push('authentication');
    return query(sql, values);
  });

  await expectError(await postRaw('false'), 400, INVALID);
  assert.equal(parsedBody, false);
  assert.deepEqual(order, ['shared middleware', 'authentication']);
});

test('ignores query selectors for both customer and admin actors', async (t) => {
  const adminSession = await session(ORIGINAL, 'fixture-admin', 'admin');
  const audit = t.mock.method(console, 'info', () => undefined);
  const otherHash = await hash(OTHER_CUSTOMER);
  const adminHash = await hash(ADMIN);
  await expectSuccess(await post(ORIGINAL, REPLACEMENT, `?userId=${ADMIN}`));
  assert.equal(await hash(ADMIN), adminHash);
  cookie = adminSession;
  await expectSuccess(await post(ORIGINAL, 'admin-fixture-new', `?id=${OTHER_CUSTOMER}`));
  assert.equal(await hash(OTHER_CUSTOMER), otherHash);
  assert.equal(await matches(REPLACEMENT), true);
  assert.equal(await matches('admin-fixture-new', ADMIN), true);
  assert.deepEqual(
    audit.mock.calls.map(({ arguments: args }) => args),
    [AUDIT_CALL, ['[audit]', { actorId: ADMIN, event: 'password.changed' }]],
  );
});

test('does not disclose that the actor row disappeared after authentication', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const db = pool();
  const query = db.query.bind(db);
  t.mock.method(db, 'query', async (sql: string, values: unknown[]) => {
    const result = await query(sql, values);
    if (sql.includes('FROM sessions')) {
      await query('DELETE FROM users WHERE id = $1', [CUSTOMER]);
    }
    return result;
  });
  await expectError(await post(ORIGINAL, REPLACEMENT), 401, WRONG);
  assert.equal(audit.mock.callCount(), 0);
});

async function waitForBlockedUpdates(count: number): Promise<void> {
  const deadline = Date.now() + 5000;
  do {
    const result = await control.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM pg_stat_activity
       WHERE application_name = $1 AND wait_event_type = 'Lock'
       AND query LIKE 'UPDATE users%'`,
      [schema],
    );
    if (result.rows[0]?.count === count) return;
    await delay(20);
  } while (Date.now() < deadline);
  assert.fail(`Expected ${count} password updates waiting on the fixture row lock`);
}

test('overlapping updates recheck the old password after the winner commits', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const lock = await pool().connect();
  const candidates = ['fictional-first', 'fictional-second'];
  let pending: Promise<PromiseSettledResult<Response>[]> | undefined;
  try {
    await lock.query('BEGIN');
    await lock.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [CUSTOMER]);
    pending = Promise.allSettled(candidates.map((candidate) => post(ORIGINAL, candidate)));
    await waitForBlockedUpdates(2);
    assert.equal(audit.mock.callCount(), 0);
  } finally {
    try {
      await lock.query('ROLLBACK');
    } finally {
      lock.release();
      await pending;
    }
  }

  assert.ok(pending);
  const statuses: number[] = [];
  for (const [index, result] of (await pending).entries()) {
    assert.equal(result.status, 'fulfilled');
    const response = result.value;
    statuses.push(response.status);
    if (response.status === 204) await expectSuccess(response);
    else await expectError(response, 401, WRONG);
    assert.equal(await matches(candidates[index]), response.status === 204);
  }
  assert.deepEqual(statuses.sort(), [204, 401]);
  assert.equal(await matches(ORIGINAL), false);
  assert.deepEqual(
    audit.mock.calls.map(({ arguments: args }) => args),
    [AUDIT_CALL],
  );
});

test('a failed audit sink does not undo or fail a committed write', async (t) => {
  const audit = t.mock.method(console, 'info', () => {
    throw new Error('Fictional audit sink failure');
  });
  await expectSuccess(await post(ORIGINAL, REPLACEMENT));
  assert.equal(await matches(REPLACEMENT), true);
  assert.deepEqual(
    audit.mock.calls.map(({ arguments: args }) => args),
    [AUDIT_CALL],
  );
});

test('unexpected parser, cookie, auth and write errors reach shared logging only as fresh errors', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  const errors = t.mock.method(console, 'error', () => undefined);
  const beforeHash = await hash();
  await expectError(
    await postRaw(JSON.stringify({ currentPassword: ORIGINAL, newPassword: CREDENTIAL_MARKER }), {
      'Content-Type': 'application/json',
      'X-Fixture-Stream-Error': '1',
    }),
    500,
    'Something went wrong',
  );
  await expectError(
    await postRaw(
      JSON.stringify({ currentPassword: ORIGINAL, newPassword: CREDENTIAL_MARKER }),
      { 'Content-Type': 'application/json', 'X-Fixture-Cookie-Error': '1' },
      '?fixture=1',
      '/API/PROFILE/PASSWORD/',
    ),
    500,
    'Something went wrong',
  );
  // A forged client-like parser error from auth must not be misclassified as bad input.
  const rawAuthError = Object.assign(new SyntaxError(CREDENTIAL_MARKER), {
    status: 400,
    type: 'entity.parse.failed',
    body: CREDENTIAL_MARKER,
  });
  const authFailure = t.mock.method(pool(), 'query', () => Promise.reject(rawAuthError));
  try {
    await expectError(await post(ORIGINAL, CREDENTIAL_MARKER), 500, 'Something went wrong');
  } finally {
    authFailure.mock.restore();
  }
  await pool().query(`
    CREATE FUNCTION reject_fixture_password() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'fictional diagnostic' USING DETAIL = 'fictional-credential-marker';
    END;
    $$;
    CREATE TRIGGER reject_fixture_password BEFORE UPDATE OF password_hash ON users
    FOR EACH ROW EXECUTE FUNCTION reject_fixture_password();
  `);
  try {
    await expectError(await post(ORIGINAL, CREDENTIAL_MARKER), 500, 'Something went wrong');
    assert.equal(await hash(), beforeHash);
  } finally {
    await pool().query('DROP TRIGGER reject_fixture_password ON users');
  }

  assert.equal(audit.mock.callCount(), 0);
  assert.equal(errors.mock.callCount(), 4);
  for (const { arguments: args } of errors.mock.calls) {
    assert.equal(args.length, 1);
    const error: unknown = args[0];
    assert.ok(error instanceof Error);
    assert.equal(error.message, 'Password change request failed');
    assert.equal(error.cause, undefined);
    assert.deepEqual(Object.getOwnPropertyNames(error).sort(), ['message', 'stack']);
    assert.doesNotMatch(error.stack ?? '', new RegExp(CREDENTIAL_MARKER));
  }
});
