import type { Pool, PoolClient } from 'pg';
import { SAVINGS_CATEGORY } from '../constants.ts';

// The pool or one connection inside a transaction: both can run a query.
type Queryable = Pool | PoolClient;

// The database's current time. In a transaction this is read after any lock waits, unlike
// now(), which is the time the transaction began. It stays a string so that no precision is
// lost on the way back into SQL.
export async function currentTime(db: Queryable): Promise<string> {
  const {
    rows: [row],
  } = await db.query<{ now: string }>('SELECT clock_timestamp()::text AS now');
  return row.now;
}

// Money that left each account on the UTC calendar day of `at`: the sum of its negative rows
// except savings movements. Incoming money does not lower it. This one function is used both by the
// transfer's daily limit check and by GET /api/accounts, so the two can never disagree.
// A UTC day is always exactly 24 hours, so the end is the start plus 24 hours.
export async function sentOnDayCents(
  db: Queryable,
  accountIds: number[],
  at: string,
): Promise<Map<number, bigint>> {
  const { rows } = await db.query<{ account_id: number; sent_cents: string }>(
    `SELECT account_id, -SUM(amount_cents) AS sent_cents
     FROM transactions
     WHERE account_id = ANY($1::int[])
       AND amount_cents < 0
       AND category IS DISTINCT FROM $3
       AND created_at >= date_trunc('day', $2::timestamptz, 'UTC')
       AND created_at < date_trunc('day', $2::timestamptz, 'UTC') + interval '24 hours'
     GROUP BY account_id`,
    [accountIds, at, SAVINGS_CATEGORY],
  );
  // Accounts with no debits that day have no row: they sent 0.
  const sent = new Map(accountIds.map((id) => [id, 0n]));
  for (const row of rows) sent.set(row.account_id, BigInt(row.sent_cents));
  return sent;
}
