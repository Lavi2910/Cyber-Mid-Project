import type { Pool, PoolClient } from 'pg';
import { TRANSACTION_PAGE_SIZE } from '../../constants.ts';
import { db } from '../../lib/db.ts';

type TransactionDirection = 'in' | 'out';

export type TransactionFilters = {
  q?: string;
  fromInclusive?: Date;
  toExclusive?: Date;
  // 'in' is strictly positive and 'out' is strictly negative; neither includes zero.
  type?: TransactionDirection;
  accountId?: number;
  page: number;
  pageSize: typeof TRANSACTION_PAGE_SIZE;
  offset: number;
};

type TransactionItem = {
  id: number;
  accountId: number;
  ref: string;
  description: string;
  category: string | null;
  amountCents: number;
  balanceAfterCents: number;
  createdAt: string;
};

export type TransactionPage = {
  items: TransactionItem[];
  page: number;
  pageSize: typeof TRANSACTION_PAGE_SIZE;
  total: number;
};
type DbInteger = string | number;

export type TransactionRow = {
  id: number | null;
  account_id: number | null;
  ref: string | null;
  description: string | null;
  category: string | null;
  amount_cents: DbInteger | null;
  balance_after_cents: DbInteger | null;
  created_at: Date | null;
  total: DbInteger;
};

const LIST_TRANSACTIONS = `
  WITH owned_accounts AS (
    SELECT id FROM accounts
    WHERE user_id = $1::integer
      AND ($8::integer IS NULL OR id = $8::integer)
  ), filtered AS (
    SELECT t.id, t.account_id, t.ref, t.description, t.category,
           t.amount_cents, t.balance_after_cents, t.created_at
    FROM transactions AS t
    JOIN owned_accounts AS a ON a.id = t.account_id
    WHERE ($2::text IS NULL OR strpos(lower(t.description), lower($2::text)) > 0)
      AND ($3::timestamptz IS NULL OR t.created_at >= $3::timestamptz)
      AND ($4::timestamptz IS NULL OR t.created_at < $4::timestamptz)
      AND ($5::text IS NULL
           OR ($5::text = 'in' AND t.amount_cents > 0)
           OR ($5::text = 'out' AND t.amount_cents < 0))
  ), counts AS (
    SELECT count(*) AS total FROM filtered
  ), page_rows AS (
    SELECT id, account_id, ref, description, category, amount_cents, balance_after_cents, created_at
    FROM filtered
    ORDER BY created_at DESC NULLS LAST, id DESC
    LIMIT $6::bigint OFFSET $7::bigint
  )
  SELECT page_rows.id, page_rows.account_id, page_rows.ref, page_rows.description,
         page_rows.category, page_rows.amount_cents::text AS amount_cents,
         page_rows.balance_after_cents::text AS balance_after_cents,
         page_rows.created_at, counts.total::text AS total
  FROM counts
  LEFT JOIN page_rows ON TRUE
  WHERE $8::integer IS NULL OR EXISTS (SELECT 1 FROM owned_accounts)
  ORDER BY page_rows.created_at DESC NULLS LAST, page_rows.id DESC
`;

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function safeInteger(value: DbInteger): number {
  if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
  if (typeof value === 'string' && /^-?[0-9]+$/.test(value)) {
    const integer = BigInt(value);
    if (integer >= -MAX_SAFE_BIGINT && integer <= MAX_SAFE_BIGINT) return Number(integer);
  }
  throw new Error('Transaction query returned an invalid or unsafe integer');
}

function utcBound(date: Date | undefined): string | null {
  // PostgreSQL accepts year 10000 without JavaScript's expanded-year prefix.
  return date?.toISOString().replace(/^\+0*/, '') ?? null;
}

export function mapTransactionPage(
  rows: TransactionRow[],
  { page, pageSize }: TransactionFilters,
): TransactionPage {
  const [first] = rows;
  if (!first) throw new Error('Transaction query did not return a count');
  const total = safeInteger(first.total);
  if (total < 0) throw new Error('Transaction query returned a negative count');

  const items: TransactionPage['items'] = [];
  for (const row of rows) {
    // A null id is the outer-join placeholder, not a transaction with a missing timestamp.
    if (row.id === null) continue;
    if (row.created_at === null) throw new Error('Transaction is missing its timestamp');
    if (
      row.account_id === null ||
      row.ref === null ||
      row.description === null ||
      row.amount_cents === null ||
      row.balance_after_cents === null
    ) {
      throw new Error('Transaction is missing required fields');
    }
    items.push({
      id: row.id,
      accountId: row.account_id,
      ref: row.ref,
      description: row.description,
      category: row.category,
      amountCents: safeInteger(row.amount_cents),
      balanceAfterCents: safeInteger(row.balance_after_cents),
      createdAt: row.created_at.toISOString(),
    });
  }
  return { items, page, pageSize, total };
}

export async function listTransactions(
  userId: number,
  filters: TransactionFilters,
  connection: Pick<Pool | PoolClient, 'query'> = db,
): Promise<TransactionPage | null> {
  const { rows } = await connection.query<TransactionRow>(LIST_TRANSACTIONS, [
    userId,
    filters.q ?? null,
    utcBound(filters.fromInclusive),
    utcBound(filters.toExclusive),
    filters.type ?? null,
    filters.pageSize,
    String(filters.offset),
    filters.accountId ?? null,
  ]);
  // Only inaccessible scoped requests suppress the count row, even for an empty page.
  if (filters.accountId !== undefined && rows.length === 0) return null;
  return mapTransactionPage(rows, filters);
}
