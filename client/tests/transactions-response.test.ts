import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTransactionPage } from '../src/pages/Transactions/transactions-response.ts';

const item = {
  id: 1,
  accountId: 2,
  ref: 'TX-1',
  description: 'Market',
  category: null,
  amountCents: Number.MIN_SAFE_INTEGER,
  balanceAfterCents: Number.MAX_SAFE_INTEGER,
  createdAt: '2024-02-29T12:34:56.789Z',
};
const firstPage = { items: [item], page: 1, pageSize: 9, total: 1 };
const invalidResponse = /Invalid transactions response/;

test('accepts safe monetary extremes, nullable category, and valid UTC timestamps', () => {
  assert.deepEqual(parseTransactionPage(firstPage, 1, item.accountId), firstPage);
});

test('accepts empty results and an empty page beyond the total', () => {
  const noMatches = { ...firstPage, items: [], total: 0 };
  const beyondLastPage = { ...firstPage, items: [], page: 2 };
  assert.deepEqual(parseTransactionPage(noMatches, 1, item.accountId), noMatches);
  assert.deepEqual(parseTransactionPage(beyondLastPage, 2, item.accountId), beyondLastPage);
});

test('rejects missing data and invalid or inconsistent pagination', () => {
  const invalidPages = [
    undefined,
    null,
    {},
    { ...firstPage, items: null },
    { ...firstPage, page: 0 },
    { ...firstPage, page: 2 },
    { ...firstPage, pageSize: 0 },
    { ...firstPage, pageSize: 8 },
    { ...firstPage, pageSize: 10 },
    { ...firstPage, pageSize: 1.5 },
    { ...firstPage, total: -1 },
    { ...firstPage, total: '1' },
    { ...firstPage, total: Number.MAX_SAFE_INTEGER + 1 },
    { ...firstPage, total: 0 },
    { ...firstPage, total: 2 },
    { ...firstPage, items: [item, item], pageSize: 1, total: 2 },
  ];
  for (const response of invalidPages) {
    assert.throws(() => parseTransactionPage(response, 1, item.accountId), invalidResponse);
  }
  const page = Number.MAX_SAFE_INTEGER;
  assert.throws(
    () => parseTransactionPage({ ...firstPage, items: [], page }, page, item.accountId),
    invalidResponse,
  );
});

test('rejects malformed items, unsafe cents, and invalid timestamps', () => {
  const invalidItems = [
    null,
    { ...item, id: 0 },
    { ...item, accountId: 1.5 },
    { ...item, accountId: item.accountId + 1 },
    { ...item, id: Number.MAX_SAFE_INTEGER + 1 },
    { ...item, ref: 1 },
    { ...item, description: undefined },
    { ...item, category: false },
    { ...item, amountCents: Number.MIN_SAFE_INTEGER - 1 },
    { ...item, balanceAfterCents: Number.MAX_SAFE_INTEGER + 1 },
    { ...item, amountCents: 0.5 },
    { ...item, balanceAfterCents: '100' },
    { ...item, createdAt: null },
    { ...item, createdAt: 'not a date' },
    { ...item, createdAt: '2026-02-29T12:34:56.789Z' },
    { ...item, createdAt: '2024-02-29T12:34:56.789+01:00' },
  ];
  for (const row of invalidItems) {
    assert.throws(
      () => parseTransactionPage({ ...firstPage, items: [row] }, 1, item.accountId),
      invalidResponse,
    );
  }
});
