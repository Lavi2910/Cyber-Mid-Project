import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import pg from 'pg';
import { SESSION_COOKIE_NAME, SESSION_ID_BYTES } from '../../constants.ts';
import { readStatementFile } from './statement-file.ts';

const DANA = 100245;
const YOAV = 100317;
const MAYA = 100512;
const ADMIN = 100001;
const LOCKED = 100688;
const DANA_ACCOUNT = '099-100245';
const YOAV_ACCOUNT = '099-100317';
const NOT_FOUND = { error: 'Statement not found' };
const CACHE_CONTROL = 'private, no-store';
const INSERT_STATEMENT =
  'INSERT INTO statements (account_id, month, file_path) VALUES ($1, $2, $3)';
const SQL_ROOT = new URL('../../../../db/', import.meta.url);
// The statements migration and seed, left out to simulate a database from before CMP-15.
const STATEMENT_FILES = ['migrations/007_statements.sql', 'seeds/006_statements.sql'];
const PDF_ROOT = new URL('../../../assets/statements/', import.meta.url);
const MIGRATOR = fileURLToPath(new URL('../../scripts/migrate.ts', import.meta.url));
const run = promisify(execFile);

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to the isolated test database');
const control = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
const schema = newSchemaName();
let db: pg.Pool | undefined;
let appServer: Server | undefined;
let origin: string;
const tokens = new Map<number, string>();
let token: string | undefined;

function setActor(id: number | null): void {
  token = id === null ? undefined : tokens.get(id);
  if (id !== null) assert.ok(token);
}

type Statement = { id: number; accountId: number; month: string };

function newSchemaName(): string {
  return `cmp15_${randomUUID().replaceAll('-', '')}`;
}

function isolatedUrl(name: string): string {
  const url = new URL(control.options.connectionString!);
  url.searchParams.set(
    'options',
    `-csearch_path=${name} -cTimeZone=Pacific/Kiritimati -cDateStyle=German,DMY -cstatement_timeout=10000`,
  );
  return url.href;
}

async function createSchema(name: string): Promise<void> {
  const {
    rows: [extension],
  } = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace FROM pg_extension e
     JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto'`,
  );
  assert.ok(extension, 'The isolated Compose database must already have pgcrypto');
  // Expose just the seed functions, not any public application tables.
  await control.query(`
    CREATE SCHEMA "${name}";
    CREATE FUNCTION "${name}".crypt(text, text) RETURNS text
    LANGUAGE sql AS $$ SELECT ${extension.namespace}.crypt($1, $2) $$;
    CREATE FUNCTION "${name}".gen_salt(text, integer) RETURNS text
    LANGUAGE sql AS $$ SELECT ${extension.namespace}.gen_salt($1, $2) $$;
  `);
}

function migrate(url: string) {
  return run(process.execPath, [MIGRATOR], {
    env: { ...process.env, DATABASE_URL: url, SEED_USER_PASSWORD: randomUUID() },
    timeout: 20000,
  });
}

before(async () => {
  await createSchema(schema);
  const url = isolatedUrl(schema);
  await migrate(url);

  process.env.DATABASE_URL = url;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';
  ({ db } = await import('../../lib/db.ts'));
  const { app } = await import('../../app.ts');
  for (const id of [DANA, YOAV, MAYA, ADMIN, LOCKED]) {
    tokens.set(id, await createSession(id));
  }

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  try {
    if (appServer) {
      const server = appServer;
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
    }
  } finally {
    try {
      await db?.end();
    } finally {
      try {
        await dropSchema(schema);
      } finally {
        await control.end();
        process.env.DATABASE_URL = databaseUrl;
      }
    }
  }
});

async function dropSchema(name: string): Promise<void> {
  await control.query(`DROP SCHEMA IF EXISTS "${name}" CASCADE`);
}

function pool(): pg.Pool {
  assert.ok(db);
  return db;
}

function request(path = '', headers?: HeadersInit): Promise<Response> {
  const requestHeaders = new Headers(headers);
  if (token) requestHeaders.set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);
  return fetch(`${origin}/api/statements${path}`, {
    headers: requestHeaders,
    signal: AbortSignal.timeout(5000),
  });
}

async function createSession(id: number, expired = false): Promise<string> {
  const session = randomBytes(SESSION_ID_BYTES).toString('hex');
  await pool().query(
    'INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, now() + $3::interval)',
    [session, id, expired ? '-1 minute' : '1 hour'],
  );
  return session;
}

async function expectError(response: Response, status: number, body: { error: string }) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get('cache-control'), CACHE_CONTROL);
  assert.deepEqual(await response.json(), body);
}

async function accountId(accountNumber: string): Promise<number> {
  const {
    rows: [account],
  } = await pool().query<{ id: number }>('SELECT id FROM accounts WHERE account_number = $1', [
    accountNumber,
  ]);
  assert.ok(account);
  return account.id;
}

async function statements(whoseAccount: number): Promise<Statement[]> {
  const { rows } = await pool().query<Statement>(
    `SELECT id, account_id AS "accountId", to_char(month, 'YYYY-MM-DD') AS month
     FROM statements WHERE account_id = $1 ORDER BY statements.month DESC, id DESC`,
    [whoseAccount],
  );
  return rows;
}

async function listFor(actor: number, query = '') {
  setActor(actor);
  const response = await request(query);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), CACHE_CONTROL);
  return (await response.json()) as { data: Statement[] };
}

async function assertPdf(response: Response, statement: Statement, bytes: Buffer): Promise<void> {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(
    response.headers.get('content-disposition'),
    `attachment; filename="statement-${statement.month.slice(0, 7)}-${statement.id}.pdf"`,
  );
  assert.equal(response.headers.get('content-length'), String(bytes.length));
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('cache-control'), CACHE_CONTROL);
  assert.equal(response.headers.get('etag'), null);
  assert.equal(response.headers.get('last-modified'), null);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
}

test('fresh migration and seed rerun leaves the original five statement rows unchanged', async () => {
  const select = 'SELECT * FROM statements ORDER BY id';
  const original = (await pool().query(select)).rows;
  assert.equal(original.length, 5);
  const { stdout } = await migrate(isolatedUrl(schema));
  assert.doesNotMatch(stdout, /^Applied /m);
  assert.deepEqual((await pool().query(select)).rows, original);
});

test('upgrades an isolated pre-CMP-15 schema without changing older rows', async () => {
  const upgrade = newSchemaName();
  const url = isolatedUrl(upgrade);
  const oldDb = new pg.Pool({ connectionString: url });
  try {
    await createSchema(upgrade);
    await oldDb.query(
      'CREATE TABLE schema_migrations (filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const connection = await oldDb.connect();
    try {
      await connection.query('BEGIN');
      await connection.query("SELECT set_config('app.seed_user_password', $1, true)", [
        randomUUID(),
      ]);
      for (const folder of ['migrations', 'seeds']) {
        for (const name of (await readdir(new URL(folder, SQL_ROOT))).sort()) {
          const file = `${folder}/${name}`;
          if (!name.endsWith('.sql') || STATEMENT_FILES.includes(file)) continue;
          await connection.query(await readFile(new URL(file, SQL_ROOT), 'utf8'));
          await connection.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
        }
      }
      await connection.query('COMMIT');
    } finally {
      connection.release(true);
    }

    const snapshot = async () => {
      const result: Record<string, { count: number; sha256: string }> = {};
      for (const table of [
        'users',
        'accounts',
        'payees',
        'transactions',
        'help_articles',
        'tickets',
        'ticket_messages',
        'sessions',
        'audit_log',
      ]) {
        const {
          rows: [row],
        } = await oldDb.query<{ count: number; data: string }>(
          `SELECT count(*)::integer AS count, coalesce(json_agg(t ORDER BY id)::text, '[]') AS data
           FROM ${table} AS t`,
        );
        result[table] = {
          count: row.count,
          sha256: createHash('sha256').update(row.data).digest('hex'),
        };
      }
      return result;
    };
    const tableNames = async () =>
      (
        await oldDb.query<{ tablename: string }>(
          'SELECT tablename FROM pg_tables WHERE schemaname = current_schema() ORDER BY tablename',
        )
      ).rows.map(({ tablename }) => tablename);
    const original = await snapshot();
    const tablesBefore = await tableNames();
    assert.equal(original.transactions.count, 45);
    const ledgerBefore = (await oldDb.query('SELECT * FROM schema_migrations ORDER BY filename'))
      .rows;
    const { stdout } = await migrate(url);
    assert.deepEqual(
      stdout.match(/^Applied .+$/gm),
      STATEMENT_FILES.map((file) => `Applied ${file}`),
    );
    const upgraded = await snapshot();
    assert.deepEqual(upgraded, original);
    assert.deepEqual(await tableNames(), [...tablesBefore, 'statements'].sort());
    assert.deepEqual(
      (
        await oldDb.query(
          'SELECT * FROM schema_migrations WHERE NOT filename = ANY($1) ORDER BY filename',
          [STATEMENT_FILES],
        )
      ).rows,
      ledgerBefore,
    );
    const rerun = await migrate(url);
    assert.doesNotMatch(rerun.stdout, /^Applied /m);
    assert.deepEqual(await snapshot(), upgraded);
    assert.deepEqual(
      (await oldDb.query('SELECT count(*)::integer AS count FROM statements')).rows,
      [{ count: 5 }],
    );
  } finally {
    try {
      await oldDb.end();
    } finally {
      await dropSchema(upgrade);
    }
  }
});

test('lists only owned statements with numeric IDs and ISO months, never file_path', async () => {
  const dana = await statements(await accountId(DANA_ACCOUNT));
  const yoav = await statements(await accountId(YOAV_ACCOUNT));
  assert.deepEqual(
    dana.map(({ month }) => month),
    ['2026-11-01', '2026-10-01', '2026-09-01', '2026-08-01'],
  );
  assert.deepEqual(
    yoav.map(({ month }) => month),
    ['2026-11-01'],
  );
  assert.deepEqual(await listFor(DANA, `?userId=${YOAV}&accountId=${yoav[0].accountId}`), {
    data: dana,
  });
  assert.deepEqual(await listFor(YOAV), { data: yoav });
  assert.deepEqual(await listFor(MAYA), { data: [] });
  assert.deepEqual(await listFor(ADMIN), { data: [] });
});

test('same-month rows are ordered by ID descending', async () => {
  const owner = await accountId(DANA_ACCOUNT);
  const [november, ...older] = await statements(owner);
  const {
    rows: [added],
  } = await pool().query<{ id: number }>(`${INSERT_STATEMENT} RETURNING id`, [
    owner,
    november.month,
    'tie.pdf',
  ]);
  try {
    assert.ok(added.id > november.id);
    assert.deepEqual(await listFor(DANA), {
      data: [{ ...november, id: added.id }, november, ...older],
    });
  } finally {
    await pool().query('DELETE FROM statements WHERE id = $1', [added.id]);
  }
});

test('downloads all five seeded PDFs without exposing a static route', async () => {
  for (const [actor, account, slug] of [
    [DANA, DANA_ACCOUNT, 'dana-katz'],
    [YOAV, YOAV_ACCOUNT, 'yoav-levi'],
  ] as const) {
    setActor(actor);
    for (const statement of await statements(await accountId(account))) {
      const basename = `${slug}-${statement.month.slice(0, 7)}.pdf`;
      const expected = await readFile(new URL(basename, PDF_ROOT));
      assert.ok(expected.includes('AMOUNT \\(USD\\)'));
      await assertPdf(
        await request(`/${statement.id}/download?file=ignored.pdf`),
        statement,
        expected,
      );
      const response = await fetch(`${origin}/assets/statements/${basename}`, {
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 404);
      await response.body?.cancel();
    }
  }
});

test('conditional downloads still authenticate, check ownership once, and send the full PDF', async (t) => {
  const [november] = await statements(await accountId(DANA_ACCOUNT));
  const expected = await readFile(new URL('dana-katz-2026-11.pdf', PDF_ROOT));
  const path = `/${november.id}/download`;
  const headers = {
    'If-None-Match': '*',
    'If-Modified-Since': 'Mon, 01 Jan 2046 00:00:00 GMT',
  };
  const spy = t.mock.method(pool(), 'query');
  setActor(DANA);
  await assertPdf(await request(path, headers), november, expected);
  const calls = spy.mock.calls.map(({ arguments: args }) => args);
  assert.equal(calls.length, 2);
  assert.match(String(calls[0][0]), /FROM sessions\s+JOIN users/);
  assert.match(String(calls[1][0]), /WHERE a\.user_id = \$1 AND s\.id = \$2/);
  assert.deepEqual(calls[1][1], [DANA, november.id]);
  setActor(YOAV);
  await expectError(await request(path, headers), 404, NOT_FOUND);
  setActor(null);
  await expectError(await request(path, headers), 401, { error: 'Not logged in' });
});

test('cross-user, non-owning admin and nonexistent IDs get the same private 404', async () => {
  const [dana] = await statements(await accountId(DANA_ACCOUNT));
  const [yoav] = await statements(await accountId(YOAV_ACCOUNT));
  for (const [actor, id] of [
    [YOAV, dana.id],
    [DANA, yoav.id],
    [ADMIN, dana.id],
    [DANA, 2_147_483_647],
  ]) {
    setActor(actor);
    await expectError(await request(`/${id}/download`), 404, NOT_FOUND);
  }
});

test('invalid IDs return 400 and unauthenticated requests return 401 with no-store', async () => {
  setActor(DANA);
  for (const id of ['0', '-1', '1.5', 'abc', '2147483648', '9007199254740992', '1%0A']) {
    await expectError(await request(`/${id}/download`), 400, { error: 'Invalid statement ID' });
  }
  setActor(null);
  await expectError(await request(), 401, { error: 'Not logged in' });
  await expectError(await request('/1/download'), 401, { error: 'Not logged in' });
});

test('unknown, expired, revoked, locked and logged-out sessions cannot list or download', async () => {
  const [statement] = await statements(await accountId(DANA_ACCOUNT));
  const expired = await createSession(DANA, true);
  const revoked = await createSession(DANA);
  await pool().query('DELETE FROM sessions WHERE id = $1', [revoked]);
  const loggedOut = await createSession(DANA);
  const logout = await fetch(`${origin}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: `${SESSION_COOKIE_NAME}=${loggedOut}` },
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(logout.status, 204);

  for (const unavailable of [
    randomBytes(SESSION_ID_BYTES).toString('hex'),
    expired,
    revoked,
    tokens.get(LOCKED),
    loggedOut,
  ]) {
    assert.ok(unavailable);
    token = unavailable;
    await expectError(await request(), 401, { error: 'Not logged in' });
    await expectError(await request(`/${statement.id}/download`), 401, { error: 'Not logged in' });
  }
});

test('the list retains statements from other owned accounts without exposing private fields', async () => {
  const current = await statements(await accountId(DANA_ACCOUNT));
  const {
    rows: [savings],
  } = await pool().query<{ id: number }>(
    "SELECT id FROM accounts WHERE user_id = $1 AND type = 'savings'",
    [DANA],
  );
  const {
    rows: [added],
  } = await pool().query<{ id: number }>(`${INSERT_STATEMENT} RETURNING id`, [
    savings.id,
    '2026-12-01',
    'savings-test.pdf',
  ]);
  try {
    assert.deepEqual(await listFor(DANA), {
      data: [{ id: added.id, accountId: savings.id, month: '2026-12-01' }, ...current],
    });
  } finally {
    await pool().query('DELETE FROM statements WHERE id = $1', [added.id]);
  }
});

test('a missing owned asset returns the same generic 404', async () => {
  const {
    rows: [missing],
  } = await pool().query<{ id: number }>(`${INSERT_STATEMENT} RETURNING id`, [
    await accountId(DANA_ACCOUNT),
    '2026-12-01',
    `missing-${randomUUID()}.pdf`,
  ]);
  try {
    setActor(DANA);
    await expectError(await request(`/${missing.id}/download`), 404, NOT_FOUND);
  } finally {
    await pool().query('DELETE FROM statements WHERE id = $1', [missing.id]);
  }
});

test('statement constraints reject invalid rows and API serializes accepted month boundaries', async () => {
  const owner = await accountId(DANA_ACCOUNT);
  for (const [values, code] of [
    [[2_147_483_647, '2026-11-01', 'okay.pdf'], '23503'],
    [[null, '2026-11-01', 'okay.pdf'], '23502'],
    [[owner, null, 'okay.pdf'], '23502'],
    [[owner, '2026-11-01', null], '23502'],
    [[owner, '2026-11-02', 'okay.pdf'], '23514'],
    [[owner, '0001-01-01 BC', 'okay.pdf'], '23514'],
    [[owner, '10000-01-01', 'okay.pdf'], '23514'],
    [[owner, '-infinity', 'okay.pdf'], '23514'],
    [[owner, 'infinity', 'okay.pdf'], '23514'],
    [[owner, '2026-11-01', '../outside.pdf'], '23514'],
    [[owner, '2026-11-01', '/outside.pdf'], '23514'],
    [[owner, '2026-11-01', 'inside.pdf\n'], '23514'],
  ] as const) {
    await assert.rejects(pool().query(INSERT_STATEMENT, [...values]), { code });
  }

  const { rows } = await pool().query<{ id: number }>(
    `WITH inserted AS (
       INSERT INTO statements (account_id, month, file_path)
       VALUES ($1, DATE '0001-01-01', $2), ($1, DATE '9999-12-01', $2)
       RETURNING id, month
     )
     SELECT id FROM inserted ORDER BY month DESC`,
    [owner, 'boundary.pdf'],
  );
  const ids = rows.map(({ id }) => id);
  try {
    const { data } = await listFor(DANA);
    assert.deepEqual(
      data.filter(({ id }) => ids.includes(id)),
      [
        { id: ids[0], accountId: owner, month: '9999-12-01' },
        { id: ids[1], accountId: owner, month: '0001-01-01' },
      ],
    );
  } finally {
    await pool().query('DELETE FROM statements WHERE id = ANY($1::integer[])', [ids]);
  }
});

test(
  'the private reader only returns regular PDFs within the verified root',
  { timeout: 5000 },
  async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'cmp15-statements-'));
    try {
      const root = join(scratch, 'statements');
      const sibling = join(scratch, 'statements-other');
      await mkdir(root);
      await mkdir(sibling);
      const bytes = Buffer.from('%PDF-1.4\n% test fixture\n');
      await writeFile(join(root, 'ok-name_1.pdf'), bytes);
      await writeFile(join(sibling, 'outside.pdf'), bytes);
      await writeFile(join(root, 'unreadable.pdf'), bytes);
      await chmod(join(root, 'unreadable.pdf'), 0);
      await symlink(join(root, 'ok-name_1.pdf'), join(root, 'inside-link.pdf'));
      await symlink(join(sibling, 'outside.pdf'), join(root, 'outside-link.pdf'));
      await mkdir(join(root, 'directory.pdf'));
      await run('mkfifo', [join(root, 'fifo.pdf')]);

      assert.deepEqual(await readStatementFile('ok-name_1.pdf', root), bytes);
      assert.equal(await readStatementFile('ok-name_1.pdf', join(scratch, 'missing-root')), null);
      for (const unsafe of [
        '../statements-other/outside.pdf',
        join(sibling, 'outside.pdf'),
        'sub\\file.pdf',
        'ok-name_1.pdf\n',
        'file\0.pdf',
        'inside-link.pdf',
        'outside-link.pdf',
        'directory.pdf',
        'fifo.pdf',
        'missing.pdf',
      ]) {
        assert.equal(await readStatementFile(unsafe, root), null, unsafe);
      }
      // Root can legitimately read a file with mode 000 (for example in a dev container).
      if (process.getuid?.() !== 0)
        assert.equal(await readStatementFile('unreadable.pdf', root), null);
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  },
);

test('unexpected query errors still return generic JSON with no-store', async (t) => {
  t.mock.method(console, 'error', () => undefined);
  setActor(DANA);
  await pool().query('ALTER TABLE statements RENAME TO temporarily_unavailable_statements');
  try {
    await expectError(await request(), 500, { error: 'Something went wrong' });
    await expectError(await request('/1/download'), 500, { error: 'Something went wrong' });
  } finally {
    await pool().query('ALTER TABLE temporarily_unavailable_statements RENAME TO statements');
  }
});
