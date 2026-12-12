import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatUsd } from '../src/lib/format.ts';
import { formatDate } from '../src/pages/Transactions/transactions-format.ts';

test('formats dates on their UTC calendar day', () => {
  assert.equal(formatDate('2026-12-02T00:00:00.000Z'), '2 Dec 2026');
  assert.equal(formatDate('2026-12-02T23:59:59.999Z'), '2 Dec 2026');
});

test('formats signed transaction amounts and balances in USD', () => {
  assert.equal(formatUsd(320000, true), '+$3,200.00');
  assert.equal(formatUsd(-8630, true), '−$86.30');
  assert.equal(formatUsd(0, true), '$0.00');
  assert.equal(formatUsd(481220), '$4,812.20');
  assert.equal(formatUsd(-1), '−$0.01');
});

test('retains exact cents for both safe-integer extremes', () => {
  assert.equal(formatUsd(Number.MAX_SAFE_INTEGER, true), '+$90,071,992,547,409.91');
  assert.equal(formatUsd(Number.MIN_SAFE_INTEGER), '−$90,071,992,547,409.91');
  assert.equal(formatUsd(Number.MAX_SAFE_INTEGER - 1), '$90,071,992,547,409.90');
});
