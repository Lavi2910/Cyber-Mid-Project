import { MAX_ACCOUNT_ID, TRANSACTIONS_PAGE_SIZE } from '../../constants.ts';
import type { Account } from '../../types.ts';
import type { Transaction, TransactionPage } from './transactions-types.ts';

const INVALID_RESPONSE = 'Invalid transactions response.';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isPositiveInteger(value: unknown): value is number {
  return isSafeInteger(value) && value > 0;
}

function isAccount(value: unknown): value is Account {
  return (
    isRecord(value) &&
    isPositiveInteger(value.id) &&
    value.id <= MAX_ACCOUNT_ID &&
    typeof value.type === 'string' &&
    value.type.trim() !== '' &&
    typeof value.numberLast4 === 'string' &&
    /^\d{4}$/.test(value.numberLast4) &&
    isSafeInteger(value.balanceCents) &&
    isSafeInteger(value.dailyLimitCents)
  );
}

export function parseAccounts(value: unknown): Account[] {
  if (!Array.isArray(value) || !value.every(isAccount)) {
    throw new Error('Invalid accounts response.');
  }
  if (new Set(value.map((account) => account.id)).size !== value.length) {
    throw new Error('Invalid accounts response.');
  }
  return value;
}

export function resolveCurrentAccount(accounts: Account[]) {
  const current = accounts.filter((account) => account.type === 'current');
  if (current.length === 0) return { status: 'missing' } as const;
  if (current.length > 1) return { status: 'ambiguous' } as const;
  return { status: 'ready', account: current[0] } as const;
}

function isUtcTimestamp(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const date = new Date(value);
  // Round-trip the API's ISO serialization to reject normalized invalid dates.
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function isTransaction(value: unknown, accountId: number): value is Transaction {
  if (!isRecord(value)) return false;
  return (
    isPositiveInteger(value.id) &&
    value.accountId === accountId &&
    typeof value.ref === 'string' &&
    typeof value.description === 'string' &&
    (value.category === null || typeof value.category === 'string') &&
    isSafeInteger(value.amountCents) &&
    isSafeInteger(value.balanceAfterCents) &&
    isUtcTimestamp(value.createdAt)
  );
}

export function parseTransactionPage(
  value: unknown,
  requestedPage: number,
  accountId: number,
): TransactionPage {
  if (!isRecord(value)) throw new Error(INVALID_RESPONSE);
  const { items, page, pageSize, total } = value;
  if (
    !isPositiveInteger(page) ||
    page !== requestedPage ||
    pageSize !== TRANSACTIONS_PAGE_SIZE ||
    !isSafeInteger(total) ||
    total < 0 ||
    !Array.isArray(items)
  ) {
    throw new Error(INVALID_RESPONSE);
  }

  const offset = (page - 1) * pageSize;
  const rows: unknown[] = items;
  if (
    !Number.isSafeInteger(offset) ||
    rows.length !== Math.min(pageSize, Math.max(0, total - offset)) ||
    !rows.every((row): row is Transaction => isTransaction(row, accountId))
  ) {
    throw new Error(INVALID_RESPONSE);
  }
  return { items: rows, page, pageSize, total };
}
