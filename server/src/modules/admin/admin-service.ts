import { db } from '../../lib/db.ts';
import { AUDIT_LOG_ENTRY_LIMIT } from '../../constants.ts';

type CustomerRow = {
  id: number;
  displayName: string;
  username: string;
  role: 'customer';
  status: 'active' | 'locked';
  balanceCents: string;
};

function readSafeInteger(value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number))
    throw new Error('Admin aggregate exceeds the safe integer range');
  return number;
}

export async function listCustomers(search: string) {
  const { rows } = await db.query<CustomerRow>(
    `SELECT u.id,
            u.display_name AS "displayName",
            u.username,
            u.role,
            u.status,
            COALESCE(SUM(a.balance_cents), 0)::text AS "balanceCents"
     FROM users AS u
     LEFT JOIN accounts AS a ON a.user_id = u.id
     WHERE u.role = 'customer'
       AND ($1 = '' OR strpos(lower(u.username), lower($1)) > 0
                    OR strpos(lower(u.display_name), lower($1)) > 0
                    OR strpos(lower(u.email), lower($1)) > 0)
     GROUP BY u.id
     ORDER BY lower(u.display_name), u.id`,
    [search],
  );

  return rows.map((row) => ({ ...row, balanceCents: readSafeInteger(row.balanceCents) }));
}

type AdminTicketSummary = {
  id: number;
  subject: string;
  status: 'open' | 'closed';
  customerName: string;
  updatedAt: Date;
};

export async function listSupportTickets(): Promise<AdminTicketSummary[]> {
  const { rows } = await db.query<AdminTicketSummary>(
    `SELECT tickets.id,
            tickets.subject,
            tickets.status,
            users.display_name AS "customerName",
            tickets.updated_at AS "updatedAt"
     FROM tickets
     JOIN users ON users.id = tickets.user_id
     WHERE users.role = 'customer'
     ORDER BY tickets.updated_at DESC, tickets.id DESC`,
  );
  return rows;
}

type AuditEntry = {
  id: number;
  actorUsername: string | null;
  event: string;
  createdAt: Date;
};

export async function listAuditEntries(): Promise<AuditEntry[]> {
  const { rows } = await db.query<AuditEntry>(
    `SELECT audit_log.id,
            users.username AS "actorUsername",
            audit_log.event,
            audit_log.created_at AS "createdAt"
     FROM audit_log
     LEFT JOIN users ON users.id = audit_log.actor_id
     ORDER BY audit_log.created_at DESC, audit_log.id DESC
     LIMIT $1`,
    [AUDIT_LOG_ENTRY_LIMIT],
  );
  return rows;
}
