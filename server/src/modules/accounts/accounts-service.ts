import { currentTime, sentOnDayCents } from '../../lib/daily-limit.ts';
import { db } from '../../lib/db.ts';

type Account = {
  id: number;
  type: string;
  numberLast4: string;
  balanceCents: number;
  dailyLimitCents: number;
  // Money out today (UTC day), counted the same way as the transfer daily limit.
  dailyUsedCents: number;
};

// pg returns BIGINT columns as strings, because they can be larger than a JS number.
type AccountRow = {
  id: number;
  type: string;
  number_last4: string;
  balance_cents: string;
  daily_limit_cents: string;
};

// Money must never be rounded: a value that does not fit a safe integer is a server error.
function toSafeInteger(value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error(`BIGINT value is not a safe integer: ${value}`);
  }
  return number;
}

// Adds today's money out to each row and maps it to the API shape.
async function toAccounts(rows: AccountRow[]): Promise<Account[]> {
  const sentToday = await sentOnDayCents(
    db,
    rows.map((row) => row.id),
    await currentTime(db),
  );
  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    numberLast4: row.number_last4,
    balanceCents: toSafeInteger(row.balance_cents),
    dailyLimitCents: toSafeInteger(row.daily_limit_cents),
    dailyUsedCents: toSafeInteger(String(sentToday.get(row.id))),
  }));
}

export async function listAccounts(userId: number): Promise<Account[]> {
  const result = await db.query<AccountRow>(
    `SELECT id, type, number_last4, balance_cents, daily_limit_cents
     FROM accounts
     WHERE user_id = $1 AND type <> 'redeemed_savings'
     ORDER BY id`,
    [userId],
  );
  return toAccounts(result.rows);
}

// Does not check who owns the account (vulnerabilities/account-by-id.md).
export async function findAccount(accountId: number): Promise<Account | null> {
  const result = await db.query<AccountRow>(
    `SELECT id, type, number_last4, balance_cents, daily_limit_cents
     FROM accounts
     WHERE id = $1 AND type <> 'redeemed_savings'`,
    [accountId],
  );
  const [account] = await toAccounts(result.rows);
  return account ?? null;
}
