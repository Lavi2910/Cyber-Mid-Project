import type { PoolClient } from 'pg';
import { audit } from '../../lib/audit.ts';
import type { AuthUser } from '../../lib/auth.ts';
import { db } from '../../lib/db.ts';

type Ticket = {
  id: number;
  subject: string;
  status: 'open' | 'closed';
};

type TicketSummary = Ticket & { updatedAt: Date };

type TicketMessage = {
  id: number;
  authorName: string;
  isStaff: boolean;
  body: string;
  createdAt: Date;
};

type TicketThread = Ticket & { messages: TicketMessage[] };

export async function listTickets(userId: number): Promise<TicketSummary[]> {
  const result = await db.query<TicketSummary>(
    `SELECT id, subject, status, updated_at AS "updatedAt"
     FROM tickets
     WHERE user_id = $1
     ORDER BY updated_at DESC, id DESC`,
    [userId],
  );
  return result.rows;
}

export async function getTicket(id: number, actor: AuthUser): Promise<TicketThread | null> {
  const access = [id, actor.id, actor.role === 'admin'];
  const {
    rows: [ticket],
  } = await db.query<Ticket>(
    `SELECT id, subject, status
     FROM tickets
     WHERE id = $1 AND (user_id = $2 OR $3::boolean)`,
    access,
  );
  if (!ticket) return null;

  const { rows: messages } = await db.query<TicketMessage>(
    `SELECT messages.id, authors.display_name AS "authorName",
            messages.is_staff AS "isStaff", messages.body, messages.created_at AS "createdAt"
     FROM ticket_messages AS messages
     JOIN tickets ON tickets.id = messages.ticket_id
     JOIN users AS authors ON authors.id = messages.author_id
     WHERE tickets.id = $1 AND (tickets.user_id = $2 OR $3::boolean)
     ORDER BY messages.created_at ASC, messages.id ASC`,
    access,
  );
  return { ...ticket, messages };
}

async function inTransaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

async function insertMessage(
  client: PoolClient,
  ticketId: number,
  actor: AuthUser,
  body: string,
): Promise<TicketMessage> {
  const {
    rows: [message],
  } = await client.query<TicketMessage>(
    `INSERT INTO ticket_messages (ticket_id, author_id, is_staff, body, created_at)
     VALUES ($1, $2, $3, $4, clock_timestamp())
     RETURNING id, (SELECT display_name FROM users WHERE id = $2) AS "authorName",
               is_staff AS "isStaff", body, created_at AS "createdAt"`,
    [ticketId, actor.id, actor.role === 'admin', body],
  );

  await client.query(
    `UPDATE tickets
     SET updated_at = GREATEST(updated_at, (SELECT created_at FROM ticket_messages WHERE id = $2))
     WHERE id = $1`,
    [ticketId, message.id],
  );
  return message;
}

export async function createTicket(
  actor: AuthUser,
  subject: string,
  body: string,
): Promise<Ticket> {
  const ticket = await inTransaction(async (client) => {
    const {
      rows: [ticket],
    } = await client.query<Ticket>(
      'INSERT INTO tickets (user_id, subject) VALUES ($1, $2) RETURNING id, subject, status',
      [actor.id, subject],
    );
    await insertMessage(client, ticket.id, actor, body);
    return ticket;
  });
  await audit(actor.id, 'ticket.created');
  return ticket;
}

export async function replyToTicket(
  id: number,
  actor: AuthUser,
  body: string,
): Promise<TicketMessage | 'closed' | null> {
  const message = await inTransaction<TicketMessage | 'closed' | null>(async (client) => {
    // The lock makes a waiting reply see a concurrent closure before writing.
    const {
      rows: [ticket],
    } = await client.query<{ status: Ticket['status'] }>(
      'SELECT status FROM tickets WHERE id = $1 AND (user_id = $2 OR $3::boolean) FOR UPDATE',
      [id, actor.id, actor.role === 'admin'],
    );
    if (!ticket) return null;
    if (ticket.status === 'closed') return 'closed';
    return insertMessage(client, id, actor, body);
  });
  if (message && message !== 'closed') await audit(actor.id, 'ticket.replied');
  return message;
}
