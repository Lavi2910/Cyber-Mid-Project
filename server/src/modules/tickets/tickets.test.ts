import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { after, before, test } from 'node:test';
import pg from 'pg';

type Actor = 'owner' | 'other' | 'admin' | 'retryOwner' | 'retryOther';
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
const actorIds: Record<Actor, number> = {
  owner: 1,
  other: 2,
  admin: 3,
  retryOwner: 4,
  retryOther: 5,
};
let appServer: Server | undefined;
let appDb: pg.Pool | undefined;
let useActor: (actor: Actor | null) => void;
let origin: string;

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
  const { config } = await import('../../config.ts');
  const { app } = await import('../../app.ts');
  useActor = (actor) => {
    config.devUserId = actor === null ? null : actorIds[actor];
  };
  for (const name of [
    '001_auth.sql',
    '004_support.sql',
    '005_ticket_creation_request.sql',
    '006_ticket_reply_request.sql',
  ]) {
    const migration = await readFile(
      new URL(`../../../../db/migrations/${name}`, import.meta.url),
      'utf8',
    );
    await db.query(migration);
  }
  await db.query(
    `INSERT INTO users (id, username, password_hash, display_name, role)
     VALUES ($1, 'owner', 'test-only', 'Ticket Owner', 'customer'),
            ($2, 'other', 'test-only', 'Other Customer', 'customer'),
            ($3, 'staff', 'test-only', 'Support Agent', 'admin'),
            ($4, 'retry_owner', 'test-only', 'Retry Customer', 'customer'),
            ($5, 'retry_other', 'test-only', 'Another Retry Customer', 'customer')`,
    [actorIds.owner, actorIds.other, actorIds.admin, actorIds.retryOwner, actorIds.retryOther],
  );
  appServer = app.listen(0, '127.0.0.1');
  await once(appServer, 'listening');
  const address = appServer.address();
  assert.ok(address && typeof address !== 'string');
  origin = `http://127.0.0.1:${address.port}/api/tickets`;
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
  const response = await fetch(
    origin + path,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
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

test('creating a ticket or replying with an oversized JSON body returns 413', async () => {
  useActor('owner');
  const body = 'x'.repeat(110 * 1024);
  for (const response of [
    await request('', { subject: 'Oversized ticket', body }),
    await request('/1/messages', { body }),
  ]) {
    assert.equal(response.status, 413);
    assert.deepEqual(response.json, { error: 'Request body is too large' });
  }
});

test('retrying ticket creation returns the original ticket and only creates one message', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
  useActor('retryOwner');
  const input = { subject: 'Retried ticket', body: 'Original message', requestId: randomUUID() };
  const invalid = await request('', { ...input, requestId: 'invalid' });
  assert.equal(invalid.status, 400);

  const responses = await Promise.all([request<Ticket>('', input), request<Ticket>('', input)]);
  const created = responses.find((response) => response.status === 201);
  assert.ok(created);
  const ticket = created.json.data;
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  for (const response of responses) assert.deepEqual(response.json.data, ticket);

  const replay = await request<Ticket>('', input);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.json.data, ticket);
  const thread = await request<Thread>(`/${ticket.id}`);
  assert.deepEqual(
    thread.json.data.messages.map((message) => message.body),
    [input.body],
  );
  assert.equal(audit.mock.callCount(), 1);

  const conflict = await request('', { ...input, body: 'Different message' });
  assert.equal(conflict.status, 409);
  assert.equal(audit.mock.callCount(), 1);

  useActor('retryOther');
  const other = await request<Ticket>('', input);
  assert.equal(other.status, 201);
  assert.notEqual(other.json.data.id, ticket.id);
});

test('retrying a reply returns the original message once for the same ticket and author', async (t) => {
  useActor('retryOwner');
  const ticket = await openTicket('Ticket with a retried reply', 'Original message');
  const path = `/${ticket.id}/messages`;
  const audit = t.mock.method(console, 'info', () => undefined);
  const input = { body: 'Retried reply', requestId: randomUUID() };
  assert.equal((await request(path, { ...input, requestId: null })).status, 400);

  const responses = await Promise.all([
    request<Message>(path, input),
    request<Message>(path, input),
  ]);
  const original = responses.find((response) => response.status === 201)?.json.data;
  assert.ok(original);
  assert.deepEqual(responses.map((response) => response.status).sort(), [200, 201]);
  for (const response of responses) assert.deepEqual(response.json.data, original);
  const conflict = await request(path, { ...input, body: 'Different reply' });
  assert.equal(conflict.status, 409);
  assert.equal(audit.mock.callCount(), 1);

  useActor('retryOther');
  assert.equal((await request(path, input)).status, 404);
  useActor('admin');
  const adminReply = await request<Message>(path, input);
  assert.equal(adminReply.status, 201);
  assert.notEqual(adminReply.json.data.id, original.id);
  assert.equal(adminReply.json.data.isStaff, true);
});

test('owners and admins can open and reply, with server-derived staff flags and activity order', async (t) => {
  const audit = t.mock.method(console, 'info', () => undefined);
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
  await appDb!.query("UPDATE tickets SET status = 'closed' WHERE id = $1", [first.id]);
  const replies = await Promise.all([
    request<Message>(`/${first.id}/messages`, { body: 'Owner reply', isStaff: true }),
    request<Message>(`/${first.id}/messages`, { body: 'Follow-up' }),
  ]);
  for (const reply of replies) {
    assert.equal(reply.status, 201);
    assert.equal(reply.json.data.isStaff, false);
  }
  const final = (await request<Thread>(`/${first.id}`)).json.data;
  assert.equal(final.status, 'closed');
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
  assert.deepEqual(
    audit.mock.calls.map(({ arguments: [, entry] }) => entry),
    [
      { actorId: actorIds.owner, event: 'ticket.created' },
      { actorId: actorIds.owner, event: 'ticket.created' },
      { actorId: actorIds.other, event: 'ticket.created' },
      { actorId: actorIds.admin, event: 'ticket.replied' },
      { actorId: actorIds.owner, event: 'ticket.replied' },
      { actorId: actorIds.owner, event: 'ticket.replied' },
    ],
  );
});

test('failed database writes roll back, while a failed audit leaves the ticket committed', async (t) => {
  useActor('owner');
  const db = appDb!;
  const audit = t.mock.method(console, 'info', () => {
    throw new Error('Audit sink unavailable in test');
  });
  t.mock.method(console, 'error', () => undefined);
  const created = await openTicket('Audit failure fixture', 'Stored despite audit failure');
  assert.equal(audit.mock.callCount(), 1);
  assert.equal((await request(`/${created.id}`)).status, 200);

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
  assert.equal(audit.mock.callCount(), 1);
});

test('tickets and messages require timestamps', async (t) => {
  t.mock.method(console, 'info', () => undefined);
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
