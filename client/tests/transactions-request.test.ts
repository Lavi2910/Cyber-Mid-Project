import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API } from '../src/constants.ts';
import { transactionsPath } from '../src/pages/Transactions/transactions-request.ts';

test('initial, applied, paged and retried queries always include the resolved account ID', () => {
  const accountId = 73;
  const empty = { q: '', from: '', to: '', type: '' } as const;
  const filters = { q: 'tea & cake', from: '2026-11-30', to: '2026-12-02', type: 'out' } as const;
  assert.equal(transactionsPath(accountId, 1, empty), `${API.transactions}?accountId=73&page=1`);
  const applied = transactionsPath(accountId, 1, filters);
  assert.equal(
    applied,
    `${API.transactions}?accountId=73&page=1&q=tea+%26+cake&from=2026-11-30&to=2026-12-02&type=out`,
  );
  const paged = transactionsPath(accountId, 2, filters);
  assert.equal(paged, applied.replace('page=1', 'page=2'));
  assert.equal(transactionsPath(accountId, 2, filters), paged);
});
