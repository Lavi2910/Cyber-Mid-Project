import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import type { Pool, PoolClient } from 'pg';
import { MAX_ACCOUNT_ID, SESSION_COOKIE_NAME, SESSION_ID_BYTES } from '../../constants.ts';
import type { TransactionPage, TransactionRow } from './transactions-service.ts';

const DANA = 100245;
const YOAV = 100317;
const MAYA = 100512;
const ADMIN = 100001;
const OMER = 100688;
const users = {
  [DANA]: { username: 'dana.k', displayName: 'Dana Katz', role: 'customer', status: 'active' },
  [YOAV]: { username: 'yoav.l', displayName: 'Yoav Levi', role: 'customer', status: 'active' },
  [MAYA]: { username: 'maya.c', displayName: 'Maya Cohen', role: 'customer', status: 'active' },
  [ADMIN]: {
    username: 'admin',
    displayName: 'Site Administrator',
    role: 'admin',
    status: 'active',
  },
  [OMER]: { username: 'omer.s', displayName: 'Omer Shapiro', role: 'customer', status: 'locked' },
};
const passwords = new Map<number, string>();
const cookies = new Map<number, string>();
let accountIds: { current: number; savings: number; card: number; yoav: number; maya: number };
const cookiePrefix = `${SESSION_COOKIE_NAME}=`;
let currentCookie: string | null = null;
const schema = `cmp13_${randomUUID().replaceAll('-', '')}`;
const gate = parseInt(schema.slice(6, 18), 16);
let control: Pool | undefined;
let db: Pool | undefined;
let appServer: Server | undefined;
let origin: string;
let listTransactions: typeof import('./transactions-service.ts').listTransactions;
let mapTransactionPage: typeof import('./transactions-service.ts').mapTransactionPage;
let validateTransactionQuery: typeof import('./transactions-controller.ts').validateTransactionQuery;
const databaseUrl = process.env.DATABASE_URL;

async function originalTransactions() {
  assert.ok(control);
  const {
    rows: [snapshot],
  } = await control.query<{ count: number; digest: string | null }>(
    'SELECT count(*)::integer AS count, md5(json_agg(t ORDER BY id)::text) AS digest FROM public.transactions AS t',
  );
  return snapshot;
}

let originalSeed: Awaited<ReturnType<typeof originalTransactions>> | undefined;

before(async () => {
  assert.ok(databaseUrl, 'Set DATABASE_URL to the isolated test database');
  control = new pg.Pool({
    connectionString: databaseUrl,
    statement_timeout: 10000,
    connectionTimeoutMillis: 3000,
  });
  const {
    rows: [catalog],
  } = await control.query<{ seeded: boolean }>(
    "SELECT to_regclass('public.transactions') IS NOT NULL AS seeded",
  );
  if (catalog.seeded) originalSeed = await originalTransactions();
  const {
    rows: [extension],
  } = await control.query<{ namespace: string }>(
    `SELECT quote_ident(n.nspname) AS namespace FROM pg_extension e
     JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto'`,
  );
  assert.ok(extension, 'Auth fixtures require pgcrypto to be installed');
  await control.query(`CREATE SCHEMA "${schema}"`);
  const url = new URL(databaseUrl);
  // Never resolve application tables through public, even if a fixture table is missing.
  url.searchParams.set(
    'options',
    `-csearch_path=${schema} -cTimeZone=America/New_York -cstatement_timeout=10000 -cidle_in_transaction_session_timeout=15000`,
  );
  process.env.DATABASE_URL = url.href;
  process.env.PORT = '0';
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1';

  ({ db } = await import('../../lib/db.ts'));
  ({ listTransactions, mapTransactionPage } = await import('./transactions-service.ts'));
  ({ validateTransactionQuery } = await import('./transactions-controller.ts'));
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
  // Login calls unqualified crypt(). Expose only that function, not the extension schema.
  await db.query(`
    CREATE FUNCTION "${schema}".crypt(text, text) RETURNS text
    LANGUAGE SQL IMMUTABLE STRICT
    RETURN ${extension.namespace}.crypt($1, $2)
  `);
  for (const [key, { username, displayName, role, status }] of Object.entries(users)) {
    const id = Number(key);
    const password = randomUUID();
    passwords.set(id, password);
    await db.query(
      `INSERT INTO users (id, username, password_hash, display_name, email, phone, role, status)
       VALUES ($1, $2, crypt($3, ${extension.namespace}.gen_salt('bf', 10)), $4,
               $2 || '@example.test', '+972 50-000-0000', $5, $6)`,
      [id, username, password, displayName, role, status],
    );
  }
  for (const name of ['003_accounts.sql', '004_payees.sql', '005_transactions.sql']) {
    await db.query(
      await readFile(new URL(`../../../../db/seeds/${name}`, import.meta.url), 'utf8'),
    );
  }
  const { rows: accounts } = await db.query<{ id: number; user_id: number; type: string }>(
    'SELECT id, user_id, type FROM accounts',
  );
  const accountId = (owner: number, type: string) => {
    const account = accounts.find((row) => row.user_id === owner && row.type === type);
    assert.ok(account, `Missing ${type} account for user ${owner}`);
    return account.id;
  };
  accountIds = {
    current: accountId(DANA, 'current'),
    savings: accountId(DANA, 'savings'),
    card: accountId(DANA, 'credit_card'),
    yoav: accountId(YOAV, 'current'),
    maya: accountId(MAYA, 'current'),
  };

  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api`;
  for (const actor of [DANA, YOAV, MAYA, ADMIN] as const) {
    cookies.set(actor, await login(actor));
  }
  setActor(DANA);
});

after(async (t) => {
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
        if (control) {
          await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
          const {
            rows: [catalog],
          } = await control.query<{ dropped: boolean }>(
            'SELECT to_regnamespace($1) IS NULL AS dropped',
            [schema],
          );
          assert.ok(catalog.dropped, 'Temporary transaction schema was removed');
          if (originalSeed) {
            assert.deepEqual(await originalTransactions(), originalSeed);
            t.diagnostic(
              `Preserved ${originalSeed.count} original transactions; temporary schema removed`,
            );
          }
        }
      } finally {
        await control?.end();
        if (databaseUrl !== undefined) process.env.DATABASE_URL = databaseUrl;
      }
    }
  }
});

async function login(actor: keyof typeof users): Promise<string> {
  const { username, role: portal } = users[actor];
  const password = passwords.get(actor);
  assert.ok(password !== undefined, 'Fixture password is available');
  const response = await fetch(`${origin}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, portal }),
    signal: AbortSignal.timeout(12000),
  });
  assert.equal(response.status, 200, `Login succeeded for ${username}`);
  const cookie = response.headers.get('set-cookie')?.split(';')[0] ?? '';
  assert.ok(cookie.startsWith(cookiePrefix) && cookie.length > cookiePrefix.length, 'Missing sid');
  await response.json();
  return cookie;
}

function setActor(id: number | null): void {
  const cookie = id === null ? null : cookies.get(id);
  assert.ok(cookie !== undefined, 'Selected actor has no fixture session');
  currentCookie = cookie;
}

async function request(query = '', cookie = currentCookie) {
  const response = await fetch(`${origin}/transactions?${query}`, {
    headers: cookie === null ? undefined : { Cookie: cookie },
    signal: AbortSignal.timeout(12000),
  });
  return { status: response.status, body: (await response.json()) as unknown };
}

function responsePage(response: Awaited<ReturnType<typeof request>>) {
  assert.equal(response.status, 200);
  return (response.body as { data: TransactionPage }).data;
}

async function httpPage(query = '') {
  return responsePage(await request(query));
}

const DEFAULT_FILTERS = { page: 1, pageSize: 9, offset: 0 };
const INVALID_RESULT = { ok: false, error: 'Invalid transaction filters' };

test('omitted and empty parameters use the same defaults', () => {
  const expected = { ok: true, filters: DEFAULT_FILTERS };
  assert.deepEqual(validateTransactionQuery({}), expected);
  assert.deepEqual(
    validateTransactionQuery(new URLSearchParams('q=&from=&to=&type=&page=')),
    expected,
  );
  assert.deepEqual(validateTransactionQuery({ q: ' \t\n ' }), expected);
});

test('search trims surrounding whitespace without changing case or literal characters', () => {
  for (const q of ['MARKET', '50%_off \\ today’s deal', "O'Brien"]) {
    assert.deepEqual(validateTransactionQuery({ q: ` \t${q}  ` }), {
      ok: true,
      filters: { ...DEFAULT_FILTERS, q },
    });
  }
});

test('normalizes all filters together and ignores unknown parameters', () => {
  const query = new URLSearchParams(
    'q=%20market%20&from=2026-11-30&to=2026-12-02&type=out&page=5&' +
      `userId=100317&userId=100512&accountId=00${MAX_ACCOUNT_ID}&pageSize=100`,
  );
  assert.deepEqual(validateTransactionQuery(query), {
    ok: true,
    filters: {
      q: 'market',
      fromInclusive: new Date('2026-11-30T00:00:00.000Z'),
      toExclusive: new Date('2026-12-03T00:00:00.000Z'),
      type: 'out',
      accountId: MAX_ACCOUNT_ID,
      page: 5,
      pageSize: 9,
      offset: 36,
    },
  });
  assert.deepEqual(validateTransactionQuery({ userId: ['1', '2'], pageSize: {} }), {
    ok: true,
    filters: DEFAULT_FILTERS,
  });
});

test('accepts open-ended dates and rolls the upper bound across a year boundary', () => {
  assert.deepEqual(validateTransactionQuery({ from: '0099-12-31' }), {
    ok: true,
    filters: { ...DEFAULT_FILTERS, fromInclusive: new Date('0099-12-31T00:00:00.000Z') },
  });
  assert.deepEqual(validateTransactionQuery({ to: '9999-12-31' }), {
    ok: true,
    filters: { ...DEFAULT_FILTERS, toExclusive: new Date('+010000-01-01T00:00:00.000Z') },
  });
});

test('a same-day leap date covers exactly that UTC calendar day', () => {
  assert.deepEqual(validateTransactionQuery({ from: '2000-02-29', to: '2000-02-29' }), {
    ok: true,
    filters: {
      ...DEFAULT_FILTERS,
      fromInclusive: new Date('2000-02-29T00:00:00.000Z'),
      toExclusive: new Date('2000-03-01T00:00:00.000Z'),
    },
  });
});

test('date bounds remain at UTC midnight across a daylight-saving transition', () => {
  assert.deepEqual(validateTransactionQuery({ from: '2026-03-08', to: '2026-03-08' }), {
    ok: true,
    filters: {
      ...DEFAULT_FILTERS,
      fromInclusive: new Date('2026-03-08T00:00:00.000Z'),
      toExclusive: new Date('2026-03-09T00:00:00.000Z'),
    },
  });
});

test('rejects invalid calendar dates and formats for either bound', () => {
  const invalidDates = [
    '0000-01-01',
    '1900-02-29',
    '2026-02-29',
    '2026-04-31',
    '2026-01-32',
    '2026-00-10',
    '2026-13-01',
    '2026-12-00',
    '2026-2-01',
    '2026-12-1',
    '10000-01-01',
    '2026/12/01',
    '2026-12-01T00:00:00Z',
    '2026-12-01\n',
    ' ',
  ];
  for (const key of ['from', 'to']) {
    for (const value of invalidDates) {
      assert.deepEqual(
        validateTransactionQuery({ [key]: value }),
        INVALID_RESULT,
        `${key}=${JSON.stringify(value)}`,
      );
    }
  }
});

test('rejects reversed dates, even when they differ by only one day', () => {
  assert.deepEqual(
    validateTransactionQuery({ from: '2026-12-03', to: '2026-12-02' }),
    INVALID_RESULT,
  );
});

test('only exact in and out directions are accepted when nonempty', () => {
  for (const type of ['in', 'out']) {
    assert.deepEqual(validateTransactionQuery({ type }), {
      ok: true,
      filters: { ...DEFAULT_FILTERS, type },
    });
  }
  for (const type of ['IN', 'all', 'incoming', ' out ', ' ', 'out\n']) {
    assert.deepEqual(validateTransactionQuery({ type }), INVALID_RESULT);
  }
});

test('parses decimal pages and computes offsets without a result count', () => {
  assert.deepEqual(validateTransactionQuery({ page: '001' }), {
    ok: true,
    filters: DEFAULT_FILTERS,
  });
  assert.deepEqual(validateTransactionQuery({ page: '6' }), {
    ok: true,
    filters: { page: 6, pageSize: 9, offset: 45 },
  });
});

test('rejects invalid page syntax rather than coercing or truncating', () => {
  const invalidPages = [
    '0',
    '000',
    '-1',
    '1.5',
    '1.0',
    'abc',
    '2junk',
    '0x10',
    '1e2',
    '+2',
    ' 2 ',
    ' ',
    '2\n',
    'Infinity',
    '9007199254740992',
  ];
  for (const page of invalidPages) {
    assert.deepEqual(validateTransactionQuery({ page }), INVALID_RESULT, JSON.stringify(page));
  }
});

test('accepts the last safe offset and rejects overflow even for safe page numbers', () => {
  assert.deepEqual(validateTransactionQuery({ page: '1000799917193444' }), {
    ok: true,
    filters: { page: 1000799917193444, pageSize: 9, offset: 9007199254740987 },
  });
  for (const page of ['1000799917193445', String(Number.MAX_SAFE_INTEGER)]) {
    assert.deepEqual(validateTransactionQuery({ page }), INVALID_RESULT);
  }
});

test('rejects duplicate parameters before interpreting values, even if both are empty', () => {
  for (const key of ['q', 'from', 'to', 'type', 'page', 'accountId']) {
    assert.deepEqual(
      validateTransactionQuery(new URLSearchParams(`${key}=&${key}=`)),
      INVALID_RESULT,
      key,
    );
    assert.deepEqual(validateTransactionQuery({ [key]: ['', ''] }), INVALID_RESULT, key);
  }
  assert.deepEqual(
    validateTransactionQuery(new URLSearchParams('page=1&pa%67e=1')),
    INVALID_RESULT,
  );
});

test('rejects recognized values that are not scalar strings', () => {
  const validParams = {
    q: 'market',
    from: '2026-12-01',
    to: '2026-12-02',
    type: 'in',
    page: '1',
    accountId: String(MAX_ACCOUNT_ID),
  };
  for (const [key, value] of Object.entries(validParams)) {
    for (const invalid of [[value], [], { nested: value }, 1, true, null, undefined]) {
      assert.deepEqual(validateTransactionQuery({ [key]: invalid }), INVALID_RESULT, key);
    }
  }
});

test('rejects bracket notation on recognized URL query parameters', () => {
  for (const query of [
    'page[]=2',
    'q[x]=market',
    'page=1&page[]=2',
    'page%5B%5D=2',
    'q%5Bx%5D=market',
    'from[0]=2026-12-01',
    'to[range][end]=2026-12-02',
    'type[]=in',
  ]) {
    assert.deepEqual(validateTransactionQuery(new URLSearchParams(query)), INVALID_RESULT, query);
  }
});

test('ignores bracket notation on unknown URL query parameters', () => {
  const query = new URLSearchParams('userId[]=1&pageSize%5Bx%5D=2&paging[page]=3');
  assert.deepEqual(validateTransactionQuery(query), { ok: true, filters: DEFAULT_FILTERS });
});

test('rejects bracketed account keys in record input, including mixed forms', () => {
  const accountId = String(MAX_ACCOUNT_ID);
  assert.deepEqual(validateTransactionQuery({ 'accountId[]': accountId }), INVALID_RESULT);
  assert.deepEqual(
    validateTransactionQuery({ accountId, 'accountId[nested]': accountId }),
    INVALID_RESULT,
  );
});

test('rejects NUL in search text for both input forms', () => {
  assert.deepEqual(validateTransactionQuery({ q: 'mar\0ket' }), INVALID_RESULT);
  assert.deepEqual(validateTransactionQuery(new URLSearchParams('q=mar%00ket')), INVALID_RESULT);
});

const filters = { page: 1, pageSize: 9, offset: 0 } as const;
const fixture: TransactionRow = {
  id: 1,
  account_id: 2,
  ref: 'TX-test',
  description: 'Fixture',
  category: null,
  amount_cents: '-9007199254740991',
  balance_after_cents: '9007199254740991',
  created_at: new Date('2026-12-02T09:00:00Z'),
  total: '9007199254740991',
};

test('maps explicit API fields and preserves safe integer endpoints', () => {
  assert.deepEqual(mapTransactionPage([fixture], filters), {
    page: 1,
    pageSize: 9,
    total: Number.MAX_SAFE_INTEGER,
    items: [
      {
        id: 1,
        accountId: 2,
        ref: 'TX-test',
        description: 'Fixture',
        category: null,
        amountCents: Number.MIN_SAFE_INTEGER,
        balanceAfterCents: Number.MAX_SAFE_INTEGER,
        createdAt: '2026-12-02T09:00:00.000Z',
      },
    ],
  });
  assert.equal(mapTransactionPage([{ ...fixture, total: 1 }], filters).total, 1);
});

test('rejects an unsafe, malformed or negative count', () => {
  for (const total of ['9007199254740992', 9007199254740992, '1.5', '-1', '']) {
    assert.throws(() => mapTransactionPage([{ ...fixture, total }], filters));
  }
});

test('rejects unsafe money or missing timestamps without returning a partial page', () => {
  for (const override of [
    { amount_cents: '-9007199254740992' },
    { balance_after_cents: '9007199254740992' },
    { created_at: null },
  ]) {
    assert.throws(() => mapTransactionPage([fixture, { ...fixture, ...override }], filters));
  }
});

test('maps the empty-page placeholder without losing total or requested page', () => {
  const placeholder: TransactionRow = {
    id: null,
    account_id: null,
    ref: null,
    description: null,
    category: null,
    amount_cents: null,
    balance_after_cents: null,
    created_at: null,
    total: '43',
  };
  assert.deepEqual(mapTransactionPage([placeholder], { ...filters, page: 6 }), {
    items: [],
    page: 6,
    pageSize: 9,
    total: 43,
  });
});

test('GET returns the exact envelope and enforces ownership even for an admin', async () => {
  const response = await request('q=salary');
  assert.deepEqual(response, {
    status: 200,
    body: {
      data: {
        items: [
          {
            id: 1,
            accountId: accountIds.current,
            ref: 'TX-884102',
            description: 'Salary - Moriah Labs Ltd',
            category: 'Income',
            amountCents: 320000,
            balanceAfterCents: 481220,
            createdAt: '2026-12-02T09:00:00.000Z',
          },
        ],
        page: 1,
        pageSize: 9,
        total: 1,
      },
    },
  });
  try {
    for (const actor of [DANA, YOAV, MAYA, ADMIN]) {
      setActor(actor);
      const page = await httpPage(`userId=${DANA}&role=admin&pageSize=100`);
      const owned = await read('', actor);
      assert.deepEqual(page, owned);
      assert.equal(page.total, actor === DANA ? 43 : actor === ADMIN ? 0 : 1);
      if (actor === ADMIN) assert.deepEqual(page.items, []);
    }
  } finally {
    setActor(DANA);
  }
});

const ACCOUNT_NOT_FOUND = { status: 404, body: { error: 'Account not found' } };

test('GET preserves all-account history or pages just the requested owned account', async () => {
  assert.equal((await httpPage()).total, 43);
  const empty = { items: [], page: 1, pageSize: 9, total: 0 };
  const current = await httpPage(`accountId=${accountIds.current}`);
  assert.equal(current.total, 42);
  assert.equal(current.items.length, 9);
  assert.ok(current.items.every(({ accountId }) => accountId === accountIds.current));
  const last = await httpPage(`accountId=${accountIds.current}&page=5`);
  assert.equal(last.total, 42);
  assert.equal(last.items.length, 6);
  assert.ok(last.items.every(({ accountId }) => accountId === accountIds.current));
  assert.deepEqual(await httpPage(`accountId=${accountIds.current}&page=6`), {
    ...empty,
    page: 6,
    total: 42,
  });
  const savings = await httpPage(`accountId=${accountIds.savings}`);
  assert.equal(savings.total, 1);
  assert.equal(savings.items.length, 1);
  assert.equal(savings.items[0].accountId, accountIds.savings);
  assert.deepEqual(await httpPage(`accountId=${accountIds.card}`), empty);
});

test('GET combines the account, date, search and direction filters and preserves both transfer legs', async () => {
  const query = 'q=transfer&from=2026-11-28&to=2026-11-28';
  for (const [accountId, type, description, amountCents] of [
    [accountIds.current, 'in', 'Transfer from savings', 50000],
    [accountIds.savings, 'out', 'Transfer to current account', -50000],
  ] as const) {
    const page = await httpPage(`accountId=${accountId}&${query}&type=${type}`);
    assert.equal(page.total, 1);
    assert.equal(page.items.length, 1);
    const [item] = page.items;
    assert.equal(item.accountId, accountId);
    assert.equal(item.description, description);
    assert.equal(item.amountCents, amountCents);
    assert.equal(item.ref, 'TX-883870');
    assert.equal(item.createdAt, '2026-11-28T09:00:00.000Z');
  }
  const noMatch = { items: [], page: 1, pageSize: 9, total: 0 };
  const scoped = `accountId=${accountIds.current}`;
  for (const filters of [
    `${query}&type=out`,
    'q=transfer&from=2026-11-29&to=2026-11-29&type=in',
    'q=salary&from=2026-11-28&to=2026-11-28&type=in',
  ]) {
    assert.deepEqual(await httpPage(`${scoped}&${filters}`), noMatch);
  }
});

test('GET does not distinguish a foreign account from a nonexistent one or trust claimed identity', async () => {
  const {
    rows: [{ missing }],
  } = await pool().query<{ missing: number }>('SELECT max(id) + 1 AS missing FROM accounts');
  for (const [actor, claimedUser, foreignId] of [
    [DANA, YOAV, accountIds.yoav],
    [YOAV, DANA, accountIds.current],
    [ADMIN, DANA, accountIds.current],
  ]) {
    const cookie = cookies.get(actor);
    assert.ok(cookie);
    const claims = `userId=${claimedUser}&role=admin`;
    assert.deepEqual(await request(`accountId=${foreignId}&${claims}`, cookie), ACCOUNT_NOT_FOUND);
    assert.deepEqual(await request(`accountId=${missing}&${claims}`, cookie), ACCOUNT_NOT_FOUND);
  }
  assert.deepEqual(
    await httpPage(`accountId=${accountIds.current}&userId=${YOAV}&role=admin`),
    await httpPage(`accountId=${accountIds.current}`),
  );
  const yoavCookie = cookies.get(YOAV);
  assert.ok(yoavCookie);
  const yoav = await request(`accountId=${accountIds.yoav}`, yoavCookie);
  assert.deepEqual(yoav, { status: 200, body: { data: await read('', YOAV) } });
});

const NOT_LOGGED_IN = { status: 401, body: { error: 'Not logged in' } };

test('GET rejects a missing sid cookie and invalid HTTP query parameters', async () => {
  setActor(null);
  try {
    assert.deepEqual(await request(), NOT_LOGGED_IN);
    assert.deepEqual(await request(`accountId=${accountIds.current}`), NOT_LOGGED_IN);
  } finally {
    setActor(DANA);
  }
  for (const query of [
    'page=0',
    'page=-1',
    'page=1.5',
    'page=abc',
    'page=9007199254740992',
    'page=1000799917193445',
    'page=1&pa%67e=2',
    'page=1&page%5B%5D=2',
    'q[x]=market',
    'q=&q=',
    'q=mar%00ket',
    'type=IN',
    'to=0000-01-01',
    'from=2026-02-29',
    'from=2026-12-03&to=2026-12-02',
    ...[
      '',
      '0',
      '-1',
      '1.5',
      'abc',
      '1e2',
      '%201',
      '%2B1',
      '%00',
      '%0A',
      String(MAX_ACCOUNT_ID + 1),
      '9007199254740992',
    ].map((value) => `accountId=${value}`),
    `accountId=${accountIds.current}&account%49d=${accountIds.current}`,
    `accountId[]=${accountIds.current}`,
    `accountId%5Bx%5D=${accountIds.current}`,
    `accountId=${accountIds.current}&accountId%5B%5D=${accountIds.current}`,
  ]) {
    assert.deepEqual(
      await request(query),
      { status: 400, body: { error: 'Invalid transaction filters' } },
      query,
    );
  }
  assert.deepEqual(await httpPage('page=0001&other[field]=ignored'), await httpPage());
});

test('GET accepts a valid session issued by login', async () => {
  const cookie = await login(DANA);
  assert.deepEqual(await request('', cookie), {
    status: 200,
    body: { data: await read('', DANA) },
  });
});

test('GET rejects an unknown sid cookie', async () => {
  const unknownSid = randomBytes(SESSION_ID_BYTES).toString('hex');
  assert.deepEqual(await request('', `${cookiePrefix}${unknownSid}`), NOT_LOGGED_IN);
});

test('GET rejects an expired session', async () => {
  const cookie = await login(DANA);
  const { rowCount } = await pool().query(
    "UPDATE sessions SET expires_at = now() - interval '1 second' WHERE id = $1",
    [cookie.slice(cookiePrefix.length)],
  );
  assert.equal(rowCount, 1);
  assert.deepEqual(await request('', cookie), NOT_LOGGED_IN);
  assert.deepEqual(await request(`accountId=${accountIds.current}`, cookie), NOT_LOGGED_IN);
});

test('GET rejects a revoked session', async () => {
  const cookie = await login(DANA);
  const { rowCount } = await pool().query('DELETE FROM sessions WHERE id = $1', [
    cookie.slice(cookiePrefix.length),
  ]);
  assert.equal(rowCount, 1);
  assert.deepEqual(await request('', cookie), NOT_LOGGED_IN);
  assert.deepEqual(await request(`accountId=${accountIds.current}`, cookie), NOT_LOGGED_IN);
});

test('GET rejects an existing session after its user is locked', async () => {
  const cookie = await login(MAYA);
  assert.equal((await request('', cookie)).status, 200);
  try {
    await pool().query("UPDATE users SET status = 'locked' WHERE id = $1", [MAYA]);
    assert.deepEqual(await request('', cookie), NOT_LOGGED_IN);
    assert.deepEqual(await request(`accountId=${accountIds.maya}`, cookie), NOT_LOGGED_IN);
  } finally {
    await pool().query("UPDATE users SET status = 'active' WHERE id = $1", [MAYA]);
  }
});

test('GET rejects a previously valid sid after logout', async () => {
  const cookie = await login(DANA);
  assert.equal((await request('', cookie)).status, 200);
  const logout = await fetch(`${origin}/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookie },
    signal: AbortSignal.timeout(12000),
  });
  assert.equal(logout.status, 204);
  assert.deepEqual(await request('', cookie), NOT_LOGGED_IN);
});

test('GET sends the same generic 500 for null timestamps, unsafe values, and query failures', async (t) => {
  const log = t.mock.method(console, 'error', () => undefined);
  const expected = { status: 500, body: { error: 'Something went wrong' } };

  // Project a malformed read for one seed row without changing the constrained table or its data.
  // Both statements run atomically in the isolated schema and are visible to the HTTP pool.
  await pool().query(`
    ALTER TABLE "${schema}".transactions RENAME TO constrained_transactions;
    CREATE VIEW "${schema}".transactions AS
      SELECT id, account_id, ref, description, category, amount_cents, balance_after_cents,
             CASE WHEN ref = 'TX-884102' THEN NULL ELSE created_at END AS created_at
      FROM "${schema}".constrained_transactions;
  `);
  try {
    await assert.rejects(read('q=salary'), /missing its timestamp/);
    assert.deepEqual(await request('q=salary'), expected);
    const emptyPage = { items: [], page: 2, pageSize: 9, total: 1 };
    assert.deepEqual(await read('q=salary&page=2'), emptyPage);
    assert.deepEqual(await httpPage('q=salary&page=2'), emptyPage);
  } finally {
    await pool().query(`
      DROP VIEW "${schema}".transactions;
      ALTER TABLE "${schema}".constrained_transactions RENAME TO transactions;
    `);
  }

  await insert(
    pool(),
    'unsafe-http',
    'http unsafe amount',
    '2026-12-08T00:00:00Z',
    '9007199254740992',
  );
  try {
    assert.deepEqual(await request('q=http+unsafe+amount'), expected);
  } finally {
    await pool().query('DELETE FROM transactions WHERE ref = $1', ['unsafe-http']);
  }

  await pool().query('ALTER TABLE transactions RENAME TO unavailable_transactions');
  try {
    assert.deepEqual(await request(), expected);
  } finally {
    await pool().query('ALTER TABLE unavailable_transactions RENAME TO transactions');
  }
  assert.equal(log.mock.callCount(), 3);
});

function pool(): Pool {
  assert.ok(db);
  return db;
}

async function read(query = '', userId = DANA, executor: Pool | PoolClient = pool()) {
  const result = validateTransactionQuery(new URLSearchParams(query));
  assert.ok(result.ok);
  const page = await listTransactions(userId, result.filters, executor);
  assert.ok(page, 'Expected an accessible transaction page');
  return page;
}

async function withFixture(run: (client: PoolClient) => Promise<void>): Promise<void> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    await run(client);
  } finally {
    try {
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  }
}

async function insert(
  client: Pool | PoolClient,
  ref: string,
  description: string,
  when: string | null,
  amount = '0',
  balance = '0',
): Promise<number> {
  const { rows } = await client.query<{ id: number }>(
    `INSERT INTO transactions (account_id, ref, description, created_at, amount_cents, balance_after_cents)
     SELECT id, $2, $3, $4::timestamptz, $5::bigint, $6::bigint
     FROM accounts WHERE user_id = $1 AND type = 'current'
     RETURNING id`,
    [DANA, ref, description, when, amount, balance],
  );
  assert.equal(rows.length, 1);
  return rows[0].id;
}

test('migration 005 makes the transaction timestamp non-nullable and preserves its default', async () => {
  const { rows } = await pool().query(
    `SELECT is_nullable, data_type, column_default
     FROM information_schema.columns
     WHERE table_schema = $1 AND table_name = 'transactions' AND column_name = 'created_at'`,
    [schema],
  );
  assert.deepEqual(rows, [
    { is_nullable: 'NO', data_type: 'timestamp with time zone', column_default: 'now()' },
  ]);
});

test('PostgreSQL rejects an explicit NULL transaction timestamp with SQLSTATE 23502', async () => {
  // withFixture rolls back the aborted transaction before releasing the connection.
  await withFixture(async (client) => {
    await assert.rejects(insert(client, 'null-stamp', 'explicit null timestamp', null), {
      code: '23502',
      schema,
      table: 'transactions',
      column: 'created_at',
    });
  });
});

test('letting created_at default stores the database transaction timestamp', async () => {
  await withFixture(async (client) => {
    const { rows } = await client.query<{ created_at: Date; used_default: boolean }>(
      `INSERT INTO transactions (account_id, ref, description, amount_cents, balance_after_cents)
       SELECT id, 'default-stamp', 'default timestamp fixture', 0, 0
       FROM accounts WHERE user_id = $1 AND type = 'current'
       RETURNING created_at, created_at = now() AS used_default`,
      [DANA],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].used_default, true);
    const { items } = await read('q=default+timestamp+fixture', DANA, client);
    assert.equal(items.length, 1);
    assert.equal(items[0].createdAt, rows[0].created_at.toISOString());
  });
});

test('official seed counts, ownership and stable page boundaries', async () => {
  const ids: number[] = [];
  for (const [index, size] of [9, 9, 9, 9, 7, 0].entries()) {
    const page = index + 1;
    const result = await read(`page=${page}`);
    assert.equal(result.page, page);
    assert.equal(result.pageSize, 9);
    assert.equal(result.total, 43);
    assert.equal(result.items.length, size);
    ids.push(...result.items.map(({ id }) => id));
  }
  const owned = await pool().query<{ id: number }>(
    `SELECT t.id FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE a.user_id = $1 ORDER BY t.created_at DESC NULLS LAST, t.id DESC`,
    [DANA],
  );
  assert.deepEqual(
    ids,
    owned.rows.map(({ id }) => id),
  );
  for (const userId of [YOAV, MAYA]) {
    const result = await read('', userId);
    assert.equal(result.total, 1);
    const { rows } = await pool().query<{ id: number }>(
      'SELECT id FROM accounts WHERE user_id = $1',
      [userId],
    );
    assert.deepEqual(
      result.items.map(({ accountId }) => accountId),
      [rows[0].id],
    );
  }
  assert.deepEqual(await read('', ADMIN), { items: [], page: 1, pageSize: 9, total: 0 });
  assert.deepEqual(await read(`userId=${YOAV}&role=admin&pageSize=100`), await read());
});

test('seed filters compose and preserve the filtered count on empty pages', async () => {
  for (const q of ['market', 'MARKET', '%20market%20']) {
    assert.equal((await read(`q=${q}`)).total, 2);
  }
  for (const [type, count, sign] of [
    ['in', 3, 1],
    ['out', 40, -1],
  ] as const) {
    const result = await read(`type=${type}`);
    assert.equal(result.total, count);
    assert.ok(result.items.every(({ amountCents }) => Math.sign(amountCents) === sign));
  }
  assert.equal((await read('from=2026-11-30&to=2026-12-02')).total, 3);
  assert.equal((await read('q=market&from=2026-11-30&to=2026-12-02&type=out')).total, 1);
  assert.deepEqual(await read('q=market&type=in'), { items: [], page: 1, pageSize: 9, total: 0 });
  assert.deepEqual(await read('q=market&page=2'), { items: [], page: 2, pageSize: 9, total: 2 });
  assert.deepEqual(await read('page=1000799917193444'), {
    items: [],
    page: 1000799917193444,
    pageSize: 9,
    total: 43,
  });
});

test('literal search characters, zero amounts and nullable category', async () => {
  await withFixture(async (client) => {
    const when = '2026-12-08T00:00:00Z';
    for (const [index, [literal, nearMiss]] of [
      ['test%percent', 'testXpercent'],
      ['test_underscore', 'testXunderscore'],
      ['test\\backslash', 'testbackslash'],
      ["test'apostrophe", 'testapostrophe'],
    ].entries()) {
      const id = await insert(client, `literal-${index}`, literal, when);
      await insert(client, `near-${index}`, nearMiss, when);
      const q = new URLSearchParams({ q: literal.toUpperCase() });
      const result = await read(q.toString(), DANA, client);
      assert.equal(result.total, 1);
      assert.equal(result.items[0].id, id);
      assert.equal(result.items[0].category, null);
      assert.equal(result.items[0].amountCents, 0);
      for (const type of ['in', 'out']) {
        q.set('type', type);
        assert.equal((await read(q.toString(), DANA, client)).total, 0);
      }
    }
  });
});

test('UTC day limits include sub-millisecond rows and support early and expanded years', async () => {
  await withFixture(async (client) => {
    for (const [day, next] of [
      ['2026-11-30', '2026-12-01'],
      ['2026-03-08', '2026-03-09'],
      ['0001-01-01', '0001-01-02'],
      ['0099-12-31', '0100-01-01'],
      ['9999-12-31', '10000-01-01'],
    ]) {
      const tag = `UTC ${day}`;
      await insert(client, 'lower', tag, `${day}T00:00:00Z`);
      await insert(client, 'upper-minus-microsecond', tag, `${day}T23:59:59.999999Z`);
      await insert(client, 'upper', tag, `${next}T00:00:00Z`);
      await client.query(
        `INSERT INTO transactions (account_id, ref, description, created_at, amount_cents, balance_after_cents)
         SELECT id, 'lower-minus-microsecond', $2, $3::timestamptz - interval '1 microsecond', 0, 0
         FROM accounts WHERE user_id = $1 AND type = 'current'`,
        [DANA, tag, `${day}T00:00:00Z`],
      );
      const query = new URLSearchParams({ q: tag, from: day, to: day });
      const result = await read(query.toString(), DANA, client);
      assert.equal(result.total, 2);
      assert.deepEqual(
        result.items.map(({ ref }) => ref),
        ['upper-minus-microsecond', 'lower'],
      );
      assert.equal(result.items[1].createdAt, `${day}T00:00:00.000Z`);
      query.set('accountId', String(accountIds.current));
      assert.deepEqual(await read(query.toString(), DANA, client), result);
    }
  });
});

test('orders ties by id across pages and sorts timestamp microseconds in PostgreSQL', async () => {
  await withFixture(async (client) => {
    const tied: number[] = [];
    for (let index = 0; index < 10; index++) {
      tied.push(await insert(client, 'tie', 'sort fixture', '2026-04-01T00:00:00.000001Z'));
    }
    const newer = await insert(client, 'newer', 'sort fixture', '2026-04-01T00:00:00.000002Z');
    const first = await read('q=sort+fixture', DANA, client);
    const second = await read('q=sort+fixture&page=2', DANA, client);
    assert.equal(first.total, 11);
    assert.equal(second.total, 11);
    assert.deepEqual(
      [...first.items, ...second.items].map(({ id }) => id),
      [newer, ...tied.reverse()],
    );
  });
});

test('reads safe money and rejects unsafe money', async () => {
  await withFixture(async (client) => {
    const when = '2026-12-08T00:00:00Z';
    await insert(client, 'safe', 'safe-money', when, '-9007199254740991', '9007199254740991');
    const safe = await read('q=safe-money', DANA, client);
    assert.equal(safe.items[0].amountCents, Number.MIN_SAFE_INTEGER);
    assert.equal(safe.items[0].balanceAfterCents, Number.MAX_SAFE_INTEGER);
    await insert(client, 'unsafe', 'overflow-money', when, '0', '9007199254740992');
    await assert.rejects(read('q=overflow-money', DANA, client), /unsafe integer/);
  });
});

test('database read errors propagate to the caller', async () => {
  await withFixture(async (client) => {
    await client.query('ALTER TABLE transactions RENAME TO hidden_transactions');
    await assert.rejects(read('', DANA, client), { code: '42P01' });
  });
});

async function waitForBlockedReader(writerPid: number): Promise<void> {
  const deadline = Date.now() + 4000;
  while (Date.now() < deadline) {
    const result = await control!.query<{ blocked: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_locks
         WHERE locktype = 'advisory' AND NOT granted
           AND $1::integer = ANY(pg_blocking_pids(pid))
       ) AS blocked`,
      [writerPid],
    );
    if (result.rows[0].blocked) return;
    await delay(20);
  }
  assert.fail('Transaction read did not reach the advisory lock barrier');
}

test('each HTTP response uses one ownership/page/count statement through a concurrent commit', async (t) => {
  const querySpy = t.mock.method(pool(), 'query');
  const countedRequest = async (query: string) => {
    const start = querySpy.mock.callCount();
    const result = await request(query);
    const statements: unknown[] = querySpy.mock.calls
      .slice(start)
      .map(({ arguments: args }) => args[0]);
    // The middleware looks up the sid once before the page/count query runs.
    assert.equal(statements.length, 2);
    assert.match(
      String(statements[0]),
      /\bFROM sessions\s+JOIN users ON users\.id = sessions\.user_id\s+WHERE sessions\.id = \$1\b/,
    );
    assert.match(String(statements[1]), /WITH owned_accounts AS/);
    return result;
  };
  const cases = [
    { page: 1, tag: 'snapshot first' },
    { page: 2, tag: 'snapshot second' },
    { page: 1, tag: 'snapshot scoped first', accountId: accountIds.current },
    { page: 2, tag: 'snapshot scoped second', accountId: accountIds.current },
    { page: 1, tag: 'snapshot ownership', accountId: accountIds.current, moveAccount: true },
  ];
  for (const { tag } of cases) {
    for (let index = 0; index < 9; index++) {
      await insert(pool(), tag, tag, '2026-01-01T00:00:00Z');
    }
  }
  // The view pauses the real SQL while evaluating the search predicate, after its snapshot exists.
  await pool().query(`
    ALTER TABLE transactions RENAME TO snapshot_transactions;
    CREATE FUNCTION "${schema}".gate_description(value text) RETURNS text
    LANGUAGE plpgsql VOLATILE AS $$
    BEGIN
      PERFORM pg_advisory_xact_lock(${gate});
      RETURN value;
    END
    $$;
    CREATE VIEW transactions AS
      SELECT id, account_id, ref, "${schema}".gate_description(description) AS description,
             category, amount_cents, balance_after_cents, created_at
      FROM snapshot_transactions;
  `);
  for (const { page, tag, accountId, moveAccount } of cases) {
    const writer = await pool().connect();
    let inFlight: ReturnType<typeof countedRequest> | undefined;
    let writerOpen = false;
    let ownershipChanged = false;
    try {
      const {
        rows: [{ pid: writerPid }],
      } = await writer.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
      const params = new URLSearchParams({ q: tag });
      if (accountId !== undefined) params.set('accountId', String(accountId));
      const lastBeforeCommit = responsePage(await countedRequest(params.toString())).items.at(-1);
      params.set('page', String(page));
      const query = params.toString();
      const beforeCommit = responsePage(await countedRequest(query));
      assert.equal(beforeCommit.total, 9);
      assert.equal(beforeCommit.items.length, page === 1 ? 9 : 0);

      await writer.query('BEGIN');
      writerOpen = true;
      await writer.query('SELECT pg_advisory_xact_lock($1::bigint)', [gate]);
      let addedId: number | undefined;
      if (moveAccount) {
        const { rowCount } = await writer.query('UPDATE accounts SET user_id = $1 WHERE id = $2', [
          YOAV,
          accountId,
        ]);
        assert.equal(rowCount, 1);
      } else {
        const {
          rows: [added],
        } = await writer.query<{ id: number }>(
          `INSERT INTO snapshot_transactions (account_id, ref, description, created_at, amount_cents, balance_after_cents)
           VALUES ($1, 'new', $2, '2026-01-02T00:00:00Z', 0, 0)
           RETURNING id`,
          [accountIds.current, tag],
        );
        addedId = added.id;
      }

      inFlight = countedRequest(query);
      // Observe early rejection while the observer is still waiting for the barrier.
      void inFlight.catch(() => undefined);
      await waitForBlockedReader(writerPid);
      await writer.query('COMMIT');
      writerOpen = false;
      ownershipChanged = moveAccount === true;

      assert.deepEqual(responsePage(await inFlight), beforeCommit);
      const afterResponse = await countedRequest(query);
      if (moveAccount) {
        assert.deepEqual(afterResponse, ACCOUNT_NOT_FOUND);
        continue;
      }
      const afterCommit = responsePage(afterResponse);
      assert.equal(afterCommit.total, 10);
      if (page === 1) {
        assert.equal(afterCommit.items.length, 9);
        assert.equal(afterCommit.items[0].id, addedId);
      } else {
        assert.ok(lastBeforeCommit);
        assert.deepEqual(afterCommit.items, [lastBeforeCommit]);
      }
    } finally {
      // Release the writer's transaction lock before awaiting the possibly blocked reader.
      try {
        if (writerOpen) await writer.query('ROLLBACK');
      } finally {
        writer.release(true);
        await inFlight?.catch(() => undefined);
        if (ownershipChanged) {
          await pool().query('UPDATE accounts SET user_id = $1 WHERE id = $2', [DANA, accountId]);
        }
      }
    }
  }
});
