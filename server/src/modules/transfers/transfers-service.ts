import type { PoolClient } from 'pg';
import {
  BANK_CODE,
  MAX_TRANSFER_REF_NUMBER,
  TRANSFER_CATEGORY,
  TRANSFER_REF_DIGITS,
  TRANSFER_REF_PREFIX,
} from '../../constants.ts';
import { audit } from '../../lib/audit.ts';
import { currentTime, sentOnDayCents } from '../../lib/daily-limit.ts';
import { inTransaction } from '../../lib/db.ts';

export type TransferInput = {
  fromAccountId: number;
  toAccountNumber: string;
  amountCents: number;
  description: string;
};

type TransferResult = {
  ref: string;
  balanceAfterCents: number;
};

// Reasons a valid request is still refused. The controller turns each into a status.
export type TransferRejection =
  | 'sourceNotFound'
  | 'invalidSourceType'
  | 'invalidDestinationType'
  | 'sameAccount'
  | 'destinationNotFound'
  | 'insufficientFunds'
  | 'dailyLimitExceeded';

// pg returns BIGINT columns as strings, because they can be larger than a JS number.
type LockedAccount = {
  id: number;
  user_id: number;
  account_number: string;
  type: string;
  balance_cents: string;
  daily_limit_cents: string;
};

async function allocateReference(client: PoolClient): Promise<string> {
  for (;;) {
    // Updating the singleton row first serializes allocations until the transfer commits.
    const {
      rows: [counter],
    } = await client.query<{ last_value: number }>(
      `UPDATE transfer_reference_counters
       SET last_value = last_value + 1
       WHERE last_value < $1
       RETURNING last_value`,
      [MAX_TRANSFER_REF_NUMBER],
    );
    if (!counter) throw new Error('No transfer references available');

    const ref = TRANSFER_REF_PREFIX + String(counter.last_value).padStart(TRANSFER_REF_DIGITS, '0');
    const { rows } = await client.query('SELECT 1 FROM transactions WHERE ref = $1 LIMIT 1', [ref]);
    if (rows.length === 0) return ref;
  }
}

// Money must never be rounded: a BIGINT that does not fit a safe integer is a server error.
function toSafeInteger(value: string): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new Error(`BIGINT value is not a safe integer: ${value}`);
  }
  return number;
}

// Changes one balance in SQL (BIGINT math, no floats) and writes the matching history row.
// Returns the account's new balance as a number. A balance that no longer fits a safe integer
// throws, which rolls back the whole transfer.
async function moveMoney(
  client: PoolClient,
  accountId: number,
  amountCents: number,
  ref: string,
  description: string,
  createdAt: string,
): Promise<number> {
  const {
    rows: [account],
  } = await client.query<{ balance_cents: string }>(
    'UPDATE accounts SET balance_cents = balance_cents + $2 WHERE id = $1 RETURNING balance_cents',
    [accountId, amountCents],
  );
  await client.query(
    `INSERT INTO transactions
       (account_id, ref, description, category, amount_cents, balance_after_cents, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [accountId, ref, description, TRANSFER_CATEGORY, amountCents, account.balance_cents, createdAt],
  );
  return toSafeInteger(account.balance_cents);
}

export async function createTransfer(
  userId: number,
  input: TransferInput,
): Promise<TransferResult | TransferRejection> {
  const isInternal = input.toAccountNumber.startsWith(`${BANK_CODE}-`);

  // Every check runs before the first write, so a refused transfer has nothing to undo.
  const outcome = await inTransaction<TransferResult | TransferRejection>(async (client) => {
    // Account numbers never change, so the destination id can be found before locking.
    let destinationId: number | null = null;
    if (isInternal) {
      const {
        rows: [destination],
      } = await client.query<{ id: number }>('SELECT id FROM accounts WHERE account_number = $1', [
        input.toAccountNumber,
      ]);
      destinationId = destination?.id ?? null;
    }

    // Lock the caller's source account and the destination, always in id order, so two
    // transfers in opposite directions cannot deadlock. A second transfer from the same
    // account waits here and then sees this one's committed balance and history.
    const { rows: locked } = await client.query<LockedAccount>(
      `SELECT id, user_id, account_number, type, balance_cents, daily_limit_cents
       FROM accounts
       WHERE (id = $1 AND user_id = $2) OR id = $3
       ORDER BY id
       FOR UPDATE`,
      [input.fromAccountId, userId, destinationId],
    );
    const source = locked.find(
      (account) => account.id === input.fromAccountId && account.user_id === userId,
    );
    const destination = locked.find((account) => account.id === destinationId);

    if (!source) return 'sourceNotFound';
    if (source.type !== 'current') return 'invalidSourceType';
    if (source.account_number === input.toAccountNumber) return 'sameAccount';
    if (isInternal && destinationId === null) return 'destinationNotFound';
    if (isInternal && destination?.type !== 'current') return 'invalidDestinationType';

    const amount = BigInt(input.amountCents);
    if (BigInt(source.balance_cents) - amount < 0n) return 'insufficientFunds';
    // Read once, after the locks: the daily limit's UTC day and the rows' created_at both come
    // from it, so a transfer that waited past UTC midnight uses the new day for both.
    const now = await currentTime(client);
    const sentToday = (await sentOnDayCents(client, [source.id], now)).get(source.id)!;
    if (sentToday + amount > BigInt(source.daily_limit_cents)) return 'dailyLimitExceeded';

    const ref = await allocateReference(client);
    const balanceAfterCents = await moveMoney(
      client,
      source.id,
      -input.amountCents,
      ref,
      input.description,
      now,
    );
    if (destinationId !== null) {
      await moveMoney(client, destinationId, input.amountCents, ref, input.description, now);
    }
    return { ref, balanceAfterCents };
  });

  // Audit only what was committed. audit() never throws, so it cannot undo the transfer.
  if (typeof outcome !== 'string') await audit(userId, 'transfer.created');
  return outcome;
}
