import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import type { TestContext } from 'node:test';
import pg from 'pg';

type Actor = 'owner' | 'other' | 'admin';
type Ticket = { id: number; subject: string; status: string };
type TicketItem = Ticket & { updatedAt: string };
type Message = {
  id: number;
  authorName: string;
  isStaff: boolean;
  body: string;
  createdAt: string;
};
type Thread = Ticket & { messages: Message[] };

const databaseUrl = process.env.DATABASE_URL;
assert.ok(databaseUrl, 'Set DATABASE_URL to a test database');

const schema = `cmp19_${randomUUID().replaceAll('-', '')}`;
const control = new pg.Pool({ connectionString: databaseUrl });
const actorIds: Record<Actor, number> = { owner: 1, other: 2, admin: 3 };
const password = randomUUID();
// Each actor logs in once; requests then send that actor's sid cookie like a browser would.
const cookies: Partial<Record<Actor, string>> = {};
let currentCookie = '';
let appServer: Server | undefined;
let appDb: pg.Pool | undefined;
let origin: string;

function useActor(actor: Actor | null) {
  currentCookie = actor === null ? '' : (cookies[actor] ?? '');
}

async function login(username: string, portal: 'customer' | 'admin') {
  const response = await fetch(`${origin}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, portal }),
  });
  assert.equal(response.status, 200);
  // "sid=<id>; Path=/; HttpOnly; ..." -> "sid=<id>", the part the browser sends back.
  return (response.headers.get('set-cookie') ?? '').split(';')[0];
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
  const { app } = await import('../../app.ts');
  for (const name of [
    '001_users.sql',
    '002_sessions.sql',
    '008_tickets.sql',
    '009_audit_log.sql',
  ]) {
    const migration = await readFile(
      new URL(`../../../../db/migrations/${name}`, import.meta.url),
      'utf8',
    );
    await db.query(migration);
  }
  await db.query(
    `INSERT INTO users (id, username, password_hash, display_name, email, phone, role)
     VALUES ($1, 'owner', crypt($4, gen_salt('bf')), 'Ticket Owner', 'owner@example.test', '100', 'customer'),
            ($2, 'other', crypt($4, gen_salt('bf')), 'Other Customer', 'other@example.test', '200', 'customer'),
            ($3, 'staff', crypt($4, gen_salt('bf')), 'Support Agent', 'staff@example.test', '300', 'admin')`,
    [actorIds.owner, actorIds.other, actorIds.admin, password],
  );
  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api`;

  cookies.owner = await login('owner', 'customer');
  cookies.other = await login('other', 'customer');
  cookies.admin = await login('staff', 'admin');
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

async function request<T>(path = '', body?: unknown) {
  const response = await fetch(`${origin}/tickets${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: currentCookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    json: (await response.json()) as { data: T; error?: string },
  };
}

async function openTicket(subject: string, body: string) {
  const response = await request<Ticket>('', { subject, body });
  assert.equal(response.status, 201);
  return response.json.data;
}

function watchAudit(t: TestContext) {
  const db = appDb!;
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

test('all ticket endpoints reject unsigned requests and validate signed-in input', async () => {
  useActor(null);
  for (const response of [
    await request(),
    await request('', { subject: 'Test', body: 'Body' }),
    await request('/1'),
    await request('/1/messages', { body: 'Body' }),
  ]) {
    assert.equal(response.status, 401);
    assert.deepEqual(response.json, { error: 'Not logged in' });
  }

  useActor('owner');
  for (const id of ['abc', '0', '-1', '1.5', '2147483648']) {
    assert.equal((await request(`/${id}`)).status, 400);
    assert.equal((await request(`/${id}/messages`, { body: 'Reply' })).status, 400);
  }
  const malformedEncoding = '/%E0%A4';
  for (const response of [
    await request(malformedEncoding),
    await request(`${malformedEncoding}/messages`, { body: 'Reply' }),
  ]) {
    assert.equal(response.status, 400);
    assert.deepEqual(response.json, { error: 'Invalid URL parameter' });
  }
  for (const payload of [{}, { subject: '   ', body: 'x' }, { subject: 'x', body: 10 }]) {
    assert.equal((await request('', payload)).status, 400);
  }
  for (const payload of [{}, { body: '   ' }, { body: ['x'] }]) {
    assert.equal((await request('/1/messages', payload)).status, 400);
  }
});

test('owners and admins can open and reply, with server-derived staff flags and activity order', async (t) => {
  const audited = watchAudit(t);
  useActor('owner');
  const first = await openTicket('First ticket', 'Original message');
  const second = await openTicket('Second ticket', 'Second message');
  assert.deepEqual(first, { id: first.id, subject: 'First ticket', status: 'open' });
  const initialList = (await request<TicketItem[]>()).json.data;
  assert.deepEqual(
    initialList.map((ticket) => ticket.id),
    [second.id, first.id],
  );

  const initial = await request<Thread>(`/${first.id}`);
  assert.equal(initial.status, 200);
  assert.equal(initial.json.data.messages.length, 1);
  const [original] = initial.json.data.messages;
  assert.equal(original.authorName, 'Ticket Owner');
  assert.equal(original.body, 'Original message');
  assert.equal(original.isStaff, false);
  assert.equal(new Date(original.createdAt).toISOString(), original.createdAt);

  useActor('other');
  const otherTicket = await openTicket('Other customer ticket', 'Other body');
  assert.deepEqual(
    (await request<TicketItem[]>()).json.data.map(({ id }) => id),
    [otherTicket.id],
  );
  const denied = await request(`/${first.id}`);
  const missing = await request('/2147483647');
  assert.deepEqual(denied, missing);
  assert.equal(denied.status, 404);
  const deniedReply = await request(`/${first.id}/messages`, { body: 'Denied' });
  assert.deepEqual(deniedReply, denied);

  useActor('admin');
  assert.deepEqual((await request()).json, { data: [] });
  assert.deepEqual(await request(`/${first.id}`), initial);
  const staff = await request<Message>(`/${first.id}/messages`, {
    body: 'Staff reply',
    isStaff: false,
  });
  assert.equal(staff.status, 201);
  assert.equal(staff.json.data.authorName, 'Support Agent');
  assert.equal(staff.json.data.isStaff, true);

  useActor('owner');
  const replies = await Promise.all([
    request<Message>(`/${first.id}/messages`, { body: 'Owner reply', isStaff: true }),
    request<Message>(`/${first.id}/messages`, { body: 'Follow-up' }),
  ]);
  for (const reply of replies) {
    assert.equal(reply.status, 201);
    assert.equal(reply.json.data.isStaff, false);
  }
  const final = (await request<Thread>(`/${first.id}`)).json.data;
  assert.equal(final.status, 'open');
  assert.deepEqual(final.messages.slice(0, 2), [original, staff.json.data]);
  assert.deepEqual(
    final.messages
      .slice(2)
      .map(({ id }) => id)
      .sort((a, b) => a - b),
    replies.map(({ json }) => json.data.id).sort((a, b) => a - b),
  );
  const latest = (await request<TicketItem[]>()).json.data;
  assert.deepEqual(
    latest.map(({ id }) => id),
    [first.id, second.id],
  );
  assert.equal(latest[0].updatedAt, final.messages.at(-1)?.createdAt);
  assert.deepEqual(audited(), [
    { actorId: actorIds.owner, event: 'ticket.created' },
    { actorId: actorIds.owner, event: 'ticket.created' },
    { actorId: actorIds.other, event: 'ticket.created' },
    { actorId: actorIds.admin, event: 'ticket.replied' },
    { actorId: actorIds.owner, event: 'ticket.replied' },
    { actorId: actorIds.owner, event: 'ticket.replied' },
  ]);
});

test('closed tickets reject owner and admin replies without writes or audit events', async (t) => {
  const audited = watchAudit(t);
  useActor('owner');
  const ticket = await openTicket('Closed ticket fixture', 'Original message');
  assert.equal((await request<Thread>(`/${ticket.id}`)).json.data.status, 'open');
  await appDb!.query("UPDATE tickets SET status = 'closed' WHERE id = $1", [ticket.id]);
  const beforeThread = await request<Thread>(`/${ticket.id}`);
  const beforeRows = await appDb!.query('SELECT * FROM tickets WHERE id = $1', [ticket.id]);
  const auditCount = audited().length;

  for (const actor of ['owner', 'admin'] as const) {
    useActor(actor);
    const response = await request(`/${ticket.id}/messages`, { body: 'Rejected reply' });
    assert.equal(response.status, 409);
    assert.deepEqual(response.json, { error: 'Ticket is closed' });
    assert.deepEqual(await request<Thread>(`/${ticket.id}`), beforeThread);
  }
  useActor('other');
  const denied = await request(`/${ticket.id}/messages`, { body: 'Not mine' });
  const missing = await request('/2147483647/messages', { body: 'Missing' });
  assert.equal(denied.status, 404);
  assert.deepEqual(denied, missing);
  assert.deepEqual(
    (await appDb!.query('SELECT * FROM tickets WHERE id = $1', [ticket.id])).rows,
    beforeRows.rows,
  );
  assert.equal(audited().length, auditCount);
});

test('a reply waiting for a closure sees the closed status after the closure commits', async (t) => {
  const audited = watchAudit(t);
  useActor('owner');
  const ticket = await openTicket('Concurrent closure fixture', 'Original message');
  const auditCount = audited().length;
  const closer = await appDb!.connect();
  let committed = false;
  try {
    await closer.query('BEGIN');
    await closer.query("UPDATE tickets SET status = 'closed' WHERE id = $1", [ticket.id]);
    const {
      rows: [{ pid }],
    } = await closer.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    const beforeRows = await closer.query('SELECT * FROM tickets WHERE id = $1', [ticket.id]);
    const reply = request(`/${ticket.id}/messages`, { body: 'Too late' });

    // Wait for a real database lock wait, rather than assuming request timing.
    let waiting = false;
    const deadline = Date.now() + 5000;
    while (!waiting && Date.now() < deadline) {
      const {
        rows: [state],
      } = await control.query<{ waiting: boolean }>(
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))) AS waiting',
        [pid],
      );
      waiting = state.waiting;
      if (!waiting) await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.ok(waiting, 'Reply must wait for the closure transaction');
    await closer.query('COMMIT');
    committed = true;
    const response = await reply;
    assert.equal(response.status, 409);
    assert.deepEqual(response.json, { error: 'Ticket is closed' });
    const thread = await request<Thread>(`/${ticket.id}`);
    assert.equal(thread.json.data.status, 'closed');
    assert.equal(thread.json.data.messages.length, 1);
    assert.deepEqual(
      (await appDb!.query('SELECT * FROM tickets WHERE id = $1', [ticket.id])).rows,
      beforeRows.rows,
    );
    assert.equal(audited().length, auditCount);
  } finally {
    if (!committed) await closer.query('ROLLBACK');
    closer.release();
  }
});

test('failed database writes roll back, while a failed audit leaves the ticket committed', async (t) => {
  useActor('owner');
  const db = appDb!;
  const logError = t.mock.method(console, 'error', () => undefined);
  await db.query('ALTER TABLE audit_log RENAME TO unavailable_audit_log');
  let created: Ticket;
  try {
    created = await openTicket('Audit failure fixture', 'Stored despite audit failure');
    assert.equal(logError.mock.callCount(), 1);
  } finally {
    await db.query('ALTER TABLE unavailable_audit_log RENAME TO audit_log');
  }
  assert.equal((await request(`/${created.id}`)).status, 200);
  const audited = watchAudit(t);

  await db.query("ALTER TABLE ticket_messages ADD CHECK (body <> 'reject first message')");
  const failedCreate = await request('', {
    subject: 'Roll back this ticket',
    body: 'reject first message',
  });
  assert.equal(failedCreate.status, 500);
  assert.deepEqual(failedCreate.json, { error: 'Something went wrong' });
  assert.equal(
    (await db.query("SELECT id FROM tickets WHERE subject = 'Roll back this ticket'")).rowCount,
    0,
  );

  const {
    rows: [fixture],
  } = await db.query<{ id: number }>(
    "INSERT INTO tickets (user_id, subject) VALUES ($1, 'Rollback reply fixture') RETURNING id",
    [actorIds.owner],
  );
  await db.query(
    "ALTER TABLE tickets ADD CHECK (subject <> 'Rollback reply fixture' OR updated_at = created_at)",
  );
  const failedReply = await request(`/${fixture.id}/messages`, { body: 'Roll back this message' });
  assert.equal(failedReply.status, 500);
  assert.equal((await request<Thread>(`/${fixture.id}`)).json.data.messages.length, 0);
  assert.equal(audited().length, 0);
});

test('tickets and messages require timestamps', async () => {
  useActor('owner');
  const { id } = await openTicket('Required timestamps fixture', 'Original message');
  const db = appDb!;

  await assert.rejects(db.query('UPDATE tickets SET created_at = NULL WHERE id = $1', [id]), {
    code: '23502',
  });
  await assert.rejects(db.query('UPDATE tickets SET updated_at = NULL WHERE id = $1', [id]), {
    code: '23502',
  });
  await assert.rejects(
    db.query('UPDATE ticket_messages SET created_at = NULL WHERE ticket_id = $1', [id]),
    { code: '23502' },
  );
});
