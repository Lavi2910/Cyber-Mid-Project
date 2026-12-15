import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseAccounts,
  resolveCurrentAccount,
} from '../src/pages/Transactions/transactions-response.ts';

const current = {
  id: 86,
  type: 'current',
  numberLast4: '0057',
  balanceCents: Number.MIN_SAFE_INTEGER,
  dailyLimitCents: Number.MAX_SAFE_INTEGER,
};
const savings = { ...current, id: 14, type: 'savings', numberLast4: '8013' };

test('resolves the current account by type, retaining its actual ID and last four digits', () => {
  const accounts = parseAccounts([savings, current]);
  assert.deepEqual(accounts, [savings, current]);
  assert.deepEqual(resolveCurrentAccount(accounts), { status: 'ready', account: current });
});

test('does not select an account when current is missing or ambiguous', () => {
  assert.deepEqual(resolveCurrentAccount(parseAccounts([])), { status: 'missing' });
  assert.deepEqual(resolveCurrentAccount(parseAccounts([savings])), { status: 'missing' });
  assert.deepEqual(resolveCurrentAccount(parseAccounts([current, { ...current, id: 77 }])), {
    status: 'ambiguous',
  });
});

test('rejects malformed accounts, including malformed non-current rows', () => {
  const malformed = [
    undefined,
    null,
    {},
    [null],
    [current, savings, savings],
    [{ ...current, id: 0 }],
    [{ ...current, id: 1.5 }],
    [{ ...current, id: '86' }],
    [{ ...current, id: 2_147_483_648 }],
    [{ ...current, id: Number.MAX_SAFE_INTEGER + 1 }],
    [{ ...current, type: false }],
    [{ ...current, type: '' }],
    [{ ...current, numberLast4: 57 }],
    [{ ...current, numberLast4: '57' }],
    [{ ...current, numberLast4: 'A057' }],
    [{ ...current, balanceCents: '1' }],
    [current, { ...savings, dailyLimitCents: Number.MAX_SAFE_INTEGER + 1 }],
  ];
  for (const value of malformed) {
    assert.throws(() => parseAccounts(value), /Invalid accounts response/);
  }
});
