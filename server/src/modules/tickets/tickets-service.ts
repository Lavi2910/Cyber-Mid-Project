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
type TicketCreation = { ticket: Ticket; created: boolean };

type TicketMessage = {
  id: number;
  authorName: string;
  isStaff: boolean;
  body: string;
  createdAt: Date;
};

type TicketThread = Ticket & { messages: TicketMessage[] };
type TicketReplyResult =
  | { status: 'created' | 'replayed'; message: TicketMessage }
  | { status: 'not-found' }
  | { status: 'conflict' };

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
  requestId: string | null = null,
): Promise<TicketMessage> {
  const {
    rows: [message],
  } = await client.query<TicketMessage>(
    `INSERT INTO ticket_messages (ticket_id, author_id, is_staff, body, created_at, reply_request_id)
     VALUES ($1, $2, $3, $4, clock_timestamp(), $5)
     RETURNING id, (SELECT display_name FROM users WHERE id = $2) AS "authorName",
               is_staff AS "isStaff", body, created_at AS "createdAt"`,
    [ticketId, actor.id, actor.role === 'admin', body, requestId],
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
  requestId: string | null,
): Promise<TicketCreation | null> {
  const result = await inTransaction<TicketCreation | null>(async (client) => {
    const {
      rows: [ticket],
    } = await client.query<Ticket>(
      `INSERT INTO tickets (user_id, subject, creation_request_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, creation_request_id) DO NOTHING
       RETURNING id, subject, status`,
      [actor.id, subject, requestId],
    );
    if (ticket) {
      await insertMessage(client, ticket.id, actor, body);
      return { ticket, created: true };
    }

    // A separate statement can see the transaction that won a concurrent insert.
    const {
      rows: [original],
    } = await client.query<Ticket & { initialBody: string }>(
      `SELECT id, subject, status,
              (SELECT body FROM ticket_messages WHERE ticket_id = tickets.id ORDER BY id LIMIT 1)
                AS "initialBody"
       FROM tickets
       WHERE user_id = $1 AND creation_request_id = $2`,
      [actor.id, requestId],
    );
    if (!original || original.subject !== subject || original.initialBody !== body) return null;
    return {
      ticket: { id: original.id, subject: original.subject, status: original.status },
      created: false,
    };
  });
  if (result?.created) await audit(actor.id, 'ticket.created');
  return result;
}

export async function replyToTicket(
  id: number,
  actor: AuthUser,
  body: string,
  requestId: string | null,
): Promise<TicketReplyResult> {
  const result = await inTransaction<TicketReplyResult>(async (client) => {
    // Serialize replies to the same ticket before assigning their activity timestamps.
    const { rowCount } = await client.query(
      'SELECT id FROM tickets WHERE id = $1 AND (user_id = $2 OR $3::boolean) FOR UPDATE',
      [id, actor.id, actor.role === 'admin'],
    );
    if (!rowCount) return { status: 'not-found' };

    if (requestId !== null) {
      const {
        rows: [original],
      } = await client.query<TicketMessage>(
        `SELECT messages.id, authors.display_name AS "authorName",
                messages.is_staff AS "isStaff", messages.body, messages.created_at AS "createdAt"
         FROM ticket_messages AS messages
         JOIN users AS authors ON authors.id = messages.author_id
         WHERE messages.ticket_id = $1 AND messages.author_id = $2 AND messages.reply_request_id = $3`,
        [id, actor.id, requestId],
      );
      if (original) {
        if (original.body !== body) return { status: 'conflict' };
        return { status: 'replayed', message: original };
      }
    }

    const message = await insertMessage(client, id, actor, body, requestId);
    return { status: 'created', message };
  });
  if (result.status === 'created') await audit(actor.id, 'ticket.replied');
  return result;
}
