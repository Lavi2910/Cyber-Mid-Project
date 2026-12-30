import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { BANK_CODE, EARLY_REDEMPTION_PERCENT, SAVINGS_CATEGORY } from '../../constants.ts';
import { audit } from '../../lib/audit.ts';
import { db, inTransaction } from '../../lib/db.ts';

export type SavingsPlan = 'flexible' | 'fixed';
export type SavingsStatus = 'active' | 'redeemed';

export type SavingsEntry = {
  id: number;
  accountId: number;
  name: string;
  plan: SavingsPlan;
  maturityDate: string | null;
  balanceCents: number;
  penaltyCents: number;
  status: SavingsStatus;
  createdAt: Date;
  redeemedAt: Date | null;
};

export type OpenSavingsInput = {
  fromAccountId: number;
  name: string;
  plan: SavingsPlan;
  maturityDate: string | null;
  initialAmountCents: number;
};

export type SavingsRejection =
  | 'accountNotFound'
  | 'savingsNotFound'
  | 'savingsRedeemed'
  | 'depositsNotAllowed'
  | 'fixedMustRedeemFully'
  | 'invalidRedemption'
  | 'termsChanged'
  | 'amountExceedsBalance'
  | 'insufficientFunds';

type AccountRow = {
  id: number;
  user_id: number;
  type: string;
  balance_cents: string;
};

type SavingsRow = {
  id: number;
  account_id: number;
  name: string;
  plan: SavingsPlan;
  maturity_date: string | null;
  status: SavingsStatus;
  created_at: Date;
  redeemed_at: Date | null;
  balance_cents: string;
};

function toSafeInteger(value: string | bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error('Savings balance is outside the safe range');
  return number;
}

function redemptionPenalty(row: SavingsRow, balance: bigint): bigint {
  const today = new Date().toISOString().slice(0, 10);
  if (
    row.status !== 'active' ||
    row.plan !== 'fixed' ||
    !row.maturity_date ||
    today >= row.maturity_date
  )
    return 0n;
  return (balance * BigInt(EARLY_REDEMPTION_PERCENT) + 99n) / 100n;
}

function toEntry(row: SavingsRow): SavingsEntry {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    plan: row.plan,
    maturityDate: row.maturity_date,
    balanceCents: toSafeInteger(row.balance_cents),
    penaltyCents: toSafeInteger(redemptionPenalty(row, BigInt(row.balance_cents))),
    status: row.status,
    createdAt: row.created_at,
    redeemedAt: row.redeemed_at,
  };
}

function newReference(): string {
  return `TX-${randomUUID()}`;
}

async function changeBalance(
  client: PoolClient,
  accountId: number,
  amountCents: bigint,
  ref: string,
  description: string,
  createdAt: Date,
): Promise<number> {
  const {
    rows: [account],
  } = await client.query<{ balance_cents: string }>(
    'UPDATE accounts SET balance_cents = balance_cents + $2 WHERE id = $1 RETURNING balance_cents',
    [accountId, amountCents.toString()],
  );
  if (!account) throw new Error('Savings account disappeared during update');
  await client.query(
    `INSERT INTO transactions
       (account_id, ref, description, category, amount_cents, balance_after_cents, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      accountId,
      ref,
      description,
      SAVINGS_CATEGORY,
      amountCents.toString(),
      account.balance_cents,
      createdAt,
    ],
  );
  return toSafeInteger(account.balance_cents);
}

async function lockAccounts(client: PoolClient, ids: number[]): Promise<AccountRow[]> {
  const { rows } = await client.query<AccountRow>(
    `SELECT id, user_id, type, balance_cents
     FROM accounts
     WHERE id = ANY($1::integer[])
     ORDER BY id
     FOR UPDATE`,
    [ids],
  );
  return rows;
}

async function savingsForOwner(
  client: PoolClient,
  savingsId: number,
  userId: number,
): Promise<SavingsRow | null> {
  const { rows } = await client.query<SavingsRow>(
    `SELECT savings.id, savings.account_id, savings.name, savings.plan,
            savings.maturity_date::text, savings.status, savings.created_at,
            savings.redeemed_at, accounts.balance_cents
     FROM savings
     JOIN accounts ON accounts.id = savings.account_id
     WHERE savings.id = $1 AND accounts.user_id = $2
     FOR UPDATE OF savings`,
    [savingsId, userId],
  );
  return rows[0] ?? null;
}

export async function listSavings(userId: number): Promise<SavingsEntry[]> {
  const { rows } = await db.query<SavingsRow>(
    `SELECT savings.id, savings.account_id, savings.name, savings.plan,
            savings.maturity_date::text, savings.status, savings.created_at,
            savings.redeemed_at, accounts.balance_cents
     FROM savings
     JOIN accounts ON accounts.id = savings.account_id
     WHERE accounts.user_id = $1
     ORDER BY savings.created_at DESC, savings.id DESC`,
    [userId],
  );
  return rows.map(toEntry);
}

export async function openSavings(
  userId: number,
  input: OpenSavingsInput,
): Promise<{ savings: SavingsEntry; ref: string | null } | SavingsRejection> {
  const outcome = await inTransaction<
    { savings: SavingsEntry; ref: string | null } | SavingsRejection
  >(async (client) => {
    const [source] = await lockAccounts(client, [input.fromAccountId]);
    if (!source || source.user_id !== userId || source.type !== 'current') {
      return 'accountNotFound';
    }
    if (BigInt(source.balance_cents) < BigInt(input.initialAmountCents)) {
      return 'insufficientFunds';
    }

    const {
      rows: [next],
    } = await client.query<{ id: string }>(
      `SELECT nextval(pg_get_serial_sequence('accounts', 'id'))::text AS id`,
    );
    const accountId = toSafeInteger(next.id);
    if (accountId > 999_999) throw new Error('No savings account numbers remain');
    const suffix = String(accountId).padStart(6, '0');
    const accountNumber = `${BANK_CODE}-${suffix}`;
    const numberLast4 = suffix.slice(-4);
    await client.query(
      `INSERT INTO accounts
         (id, user_id, type, account_number, number_last4, balance_cents, daily_limit_cents)
       VALUES ($1, $2, 'savings', $3, $4, 0, 0)`,
      [accountId, userId, accountNumber, numberLast4],
    );
    const {
      rows: [created],
    } = await client.query<SavingsRow>(
      `INSERT INTO savings (account_id, name, plan, maturity_date)
       VALUES ($1, $2, $3, $4)
       RETURNING id, account_id, name, plan, maturity_date::text, status, created_at,
                 redeemed_at, '0'::text AS balance_cents`,
      [accountId, input.name, input.plan, input.maturityDate],
    );

    let ref: string | null = null;
    if (input.initialAmountCents > 0) {
      ref = newReference();
      const now = new Date();
      await changeBalance(
        client,
        source.id,
        -BigInt(input.initialAmountCents),
        ref,
        `Open savings: ${input.name}`,
        now,
      );
      const balanceCents = await changeBalance(
        client,
        accountId,
        BigInt(input.initialAmountCents),
        ref,
        `Opening deposit: ${input.name}`,
        now,
      );
      created.balance_cents = String(balanceCents);
    }
    return { savings: toEntry(created), ref };
  });
  if (typeof outcome !== 'string') await audit(userId, 'savings.opened');
  return outcome;
}

export async function depositSavings(
  userId: number,
  savingsId: number,
  fromAccountId: number,
  amountCents: number,
): Promise<
  { ref: string; currentBalanceCents: number; savingsBalanceCents: number } | SavingsRejection
> {
  const outcome = await inTransaction<
    { ref: string; currentBalanceCents: number; savingsBalanceCents: number } | SavingsRejection
  >(async (client) => {
    const savings = await savingsForOwner(client, savingsId, userId);
    if (!savings) return 'savingsNotFound';
    const accounts = await lockAccounts(client, [fromAccountId, savings.account_id]);
    const source = accounts.find((account) => account.id === fromAccountId);
    if (!source || source.user_id !== userId || source.type !== 'current') {
      return 'accountNotFound';
    }
    if (savings.status === 'redeemed') return 'savingsRedeemed';
    if (savings.plan !== 'flexible') return 'depositsNotAllowed';
    if (BigInt(source.balance_cents) < BigInt(amountCents)) return 'insufficientFunds';

    const ref = newReference();
    const now = new Date();
    const currentBalanceCents = await changeBalance(
      client,
      source.id,
      -BigInt(amountCents),
      ref,
      `Savings deposit: ${savings.name}`,
      now,
    );
    const savingsBalanceCents = await changeBalance(
      client,
      savings.account_id,
      BigInt(amountCents),
      ref,
      `Deposit to savings: ${savings.name}`,
      now,
    );
    return { ref, currentBalanceCents, savingsBalanceCents };
  });
  if (typeof outcome !== 'string') await audit(userId, 'savings.deposited');
  return outcome;
}

export async function redeemSavings(
  userId: number,
  savingsId: number,
  toAccountId: number,
  terms: { amountCents?: number; expectedPenaltyCents?: number; closeEmpty: boolean },
): Promise<
  | {
      ref: string | null;
      redeemedCents: number;
      penaltyCents: number;
      creditedCents: number;
      currentBalanceCents: number;
      savingsBalanceCents: number;
      status: SavingsStatus;
    }
  | SavingsRejection
> {
  const outcome = await inTransaction<
    | {
        ref: string | null;
        redeemedCents: number;
        penaltyCents: number;
        creditedCents: number;
        currentBalanceCents: number;
        savingsBalanceCents: number;
        status: SavingsStatus;
      }
    | SavingsRejection
  >(async (client) => {
    const savings = await savingsForOwner(client, savingsId, userId);
    if (!savings) return 'savingsNotFound';
    const accounts = await lockAccounts(client, [toAccountId, savings.account_id]);
    const destination = accounts.find((account) => account.id === toAccountId);
    const savingsAccount = accounts.find((account) => account.id === savings.account_id);
    if (!destination || destination.user_id !== userId || destination.type !== 'current') {
      return 'accountNotFound';
    }
    if (!savingsAccount) return 'savingsNotFound';
    if (savings.status === 'redeemed') return 'savingsRedeemed';

    const balance = BigInt(savingsAccount.balance_cents);
    const { amountCents, expectedPenaltyCents, closeEmpty } = terms;
    const penalty = redemptionPenalty(savings, balance);
    if (savings.plan === 'fixed') {
      if (amountCents !== undefined) return 'fixedMustRedeemFully';
      if (closeEmpty || expectedPenaltyCents === undefined) return 'invalidRedemption';
      if (BigInt(expectedPenaltyCents) !== penalty) return 'termsChanged';
    } else {
      if (expectedPenaltyCents !== undefined) return 'invalidRedemption';
      if (closeEmpty) {
        if (amountCents !== undefined) return 'invalidRedemption';
        if (balance !== 0n) return 'termsChanged';
      } else if (amountCents === undefined) return 'invalidRedemption';
    }
    const redeemed = amountCents === undefined ? balance : BigInt(amountCents);
    if (redeemed > balance) return 'amountExceedsBalance';
    const credited = redeemed - penalty;
    const isFull = redeemed === balance;
    let ref: string | null = null;
    let currentBalanceCents = toSafeInteger(destination.balance_cents);
    let savingsBalanceCents = toSafeInteger(savingsAccount.balance_cents);
    if (redeemed > 0n) {
      ref = newReference();
      const now = new Date();
      savingsBalanceCents = await changeBalance(
        client,
        savings.account_id,
        -redeemed,
        ref,
        `Redeem savings: ${savings.name}`,
        now,
      );
      currentBalanceCents = await changeBalance(
        client,
        destination.id,
        credited,
        ref,
        penalty > 0n
          ? `Early savings redemption: ${savings.name}`
          : `Savings redemption: ${savings.name}`,
        now,
      );
    }
    if (isFull) {
      await client.query(
        `UPDATE savings SET status = 'redeemed', redeemed_at = now() WHERE id = $1`,
        [savings.id],
      );
      await client.query(`UPDATE accounts SET type = 'redeemed_savings' WHERE id = $1`, [
        savings.account_id,
      ]);
    }
    return {
      ref,
      redeemedCents: toSafeInteger(redeemed),
      penaltyCents: toSafeInteger(penalty),
      creditedCents: toSafeInteger(credited),
      currentBalanceCents,
      savingsBalanceCents,
      status: isFull ? 'redeemed' : 'active',
    };
  });
  if (typeof outcome !== 'string') await audit(userId, 'savings.redeemed');
  return outcome;
}
