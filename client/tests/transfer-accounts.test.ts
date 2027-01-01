import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  accountsLoaded,
  accountsLoadFailed,
  createRequestCounter,
  transferSourceAccounts,
} from '../src/pages/Transfer/transfer-accounts.ts';
import type { AccountsState } from '../src/pages/Transfer/transfer-accounts.ts';
import type { TransferAccount } from '../src/pages/Transfer/transfer-types.ts';

function account(balanceCents: number): TransferAccount {
  return {
    id: 1,
    type: 'current',
    numberLast4: '0245',
    balanceCents,
    dailyLimitCents: 500000,
    dailyUsedCents: 0,
  };
}

const before = [account(481220)];
const after = [account(480220)];

test('ordinary transfers use current accounts only', () => {
  assert.deepEqual(
    transferSourceAccounts([
      ...before,
      { ...before[0], id: 2, type: 'savings' },
      { ...before[0], id: 3, type: 'credit_card' },
    ]),
    before,
  );
});

// Runs answers through the page's rules: only the newest request's answer is applied.
function applyInOrder(
  start: AccountsState,
  answers: { requestId: number; result: TransferAccount[] | Error }[],
  isLatest: (requestId: number) => boolean,
): AccountsState {
  return answers.reduce((state, { requestId, result }) => {
    if (!isLatest(requestId)) return state;
    return result instanceof Error
      ? accountsLoadFailed(state, result.message)
      : accountsLoaded(result);
  }, start);
}

test('a successful load shows the accounts as current', () => {
  assert.deepEqual(accountsLoaded(before), { status: 'ready', data: before, isOutdated: false });
});

test('a failed first load shows the error (and the page its Try again)', () => {
  assert.deepEqual(accountsLoadFailed({ status: 'loading' }, 'Cannot reach the server'), {
    status: 'error',
    message: 'Cannot reach the server',
  });
});

test('a failed reload keeps the accounts shown and marks them out of date', () => {
  assert.deepEqual(accountsLoadFailed(accountsLoaded(before), 'Cannot reach the server'), {
    status: 'ready',
    data: before,
    isOutdated: true,
  });
});

test('a successful reload after a failed one clears the out-of-date mark', () => {
  const requests = createRequestCounter();
  const failed = requests.start();
  const outdated = applyInOrder(
    accountsLoaded(before),
    [{ requestId: failed, result: new Error('Cannot reach the server') }],
    requests.isLatest,
  );
  const refreshed = requests.start();
  const state = applyInOrder(
    outdated,
    [{ requestId: refreshed, result: after }],
    requests.isLatest,
  );
  assert.deepEqual(state, { status: 'ready', data: after, isOutdated: false });
});

test('only the newest request counts as the latest', () => {
  const requests = createRequestCounter();
  const first = requests.start();
  const second = requests.start();
  assert.notEqual(first, second);
  assert.equal(requests.isLatest(first), false);
  assert.equal(requests.isLatest(second), true);
});

test('counters of different pages are independent', () => {
  const one = createRequestCounter();
  const two = createRequestCounter();
  const fromOne = one.start();
  one.start();
  assert.equal(two.isLatest(two.start()), true);
  assert.equal(one.isLatest(fromOne), false);
});

test('a refresh sent before a transfer cannot overwrite the balances loaded after it', () => {
  const requests = createRequestCounter();
  const refresh = requests.start(); // slow, sent before the transfer: old balances
  const afterTransfer = requests.start(); // sent after the transfer's answer: new balances
  const state = applyInOrder(
    accountsLoadFailed(accountsLoaded(before), 'Cannot reach the server'),
    [
      { requestId: afterTransfer, result: after },
      { requestId: refresh, result: before },
    ],
    requests.isLatest,
  );
  assert.deepEqual(state, { status: 'ready', data: after, isOutdated: false });
});

test('an older success arriving after a newer failure keeps the out-of-date mark', () => {
  const requests = createRequestCounter();
  const older = requests.start();
  const newer = requests.start();
  const state = applyInOrder(
    accountsLoaded(before),
    [
      { requestId: newer, result: new Error('Cannot reach the server') },
      { requestId: older, result: after },
    ],
    requests.isLatest,
  );
  assert.deepEqual(state, { status: 'ready', data: before, isOutdated: true });
});

test('an older failure arriving after a newer success does not mark fresh data out of date', () => {
  const requests = createRequestCounter();
  const older = requests.start();
  const newer = requests.start();
  const state = applyInOrder(
    accountsLoaded(before),
    [
      { requestId: newer, result: after },
      { requestId: older, result: new Error('Cannot reach the server') },
    ],
    requests.isLatest,
  );
  assert.deepEqual(state, { status: 'ready', data: after, isOutdated: false });
});
