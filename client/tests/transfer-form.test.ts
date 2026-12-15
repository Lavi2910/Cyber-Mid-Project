import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkDescription,
  dailyLimitSummary,
  isBastionAccount,
  normalizeAccountNumber,
  parseAmountCents,
  toTransferRequest,
  validateTransfer,
} from '../src/pages/Transfer/transfer-form.ts';
import type { TransferAccount } from '../src/pages/Transfer/transfer-types.ts';

const ok = <T>(value: T) => ({ ok: true, value });
const WRONG_FORMAT = 'Enter an amount like 250 or 250.50.';

const account: TransferAccount = {
  id: 7,
  type: 'current',
  numberLast4: '0245',
  balanceCents: 1,
  dailyLimitCents: 1,
  dailyUsedCents: 0,
};

test('turns dollar amounts into exact integer cents', () => {
  const cases: [string, number][] = [
    ['250', 25000],
    ['250.5', 25050],
    ['250.50', 25050],
    ['0.01', 1],
    ['0.29', 29],
    ['19.99', 1999],
    ['4812.20', 481220],
    ['1.10', 110],
    ['  7.05  ', 705],
    ['0.07', 7],
    ['007.50', 750],
    ['90071992547409.91', Number.MAX_SAFE_INTEGER],
  ];
  for (const [input, cents] of cases) assert.deepEqual(parseAmountCents(input), ok(cents), input);
  // Float multiplication would get some of these wrong; integer math must not.
  for (let cents = 0; cents < 100; cents++) {
    assert.deepEqual(parseAmountCents(`1.${String(cents).padStart(2, '0')}`), ok(100 + cents));
  }
});

test('refuses amounts that are not plain positive dollars and cents', () => {
  const wrongFormat = [
    '-5',
    '+5',
    'abc',
    '1,000',
    '1e3',
    '1.234',
    '.5',
    '5.',
    '1 000',
    '٣',
    '0x10',
    'NaN',
    'Infinity',
  ];
  for (const input of wrongFormat) {
    assert.deepEqual(parseAmountCents(input), { ok: false, error: WRONG_FORMAT }, input);
  }
  for (const input of ['', '   ']) {
    assert.deepEqual(parseAmountCents(input), { ok: false, error: 'Enter an amount.' });
  }
  for (const input of ['0', '0.0', '0.00', '000']) {
    assert.deepEqual(
      parseAmountCents(input),
      { ok: false, error: 'The amount must be more than $0.00.' },
      input,
    );
  }
  for (const input of ['90071992547409.92', '99999999999999999999']) {
    assert.deepEqual(parseAmountCents(input), { ok: false, error: 'The amount is too large.' });
  }
});

test('6 digits become a Bastion account number; anything else must be BBB-NNNNNN', () => {
  assert.equal(normalizeAccountNumber('100317'), '099-100317');
  assert.equal(normalizeAccountNumber(' 100317 '), '099-100317');
  assert.equal(normalizeAccountNumber('099-100317'), '099-100317');
  assert.equal(normalizeAccountNumber('010-109001'), '010-109001');
  for (const bad of ['', '10031', '1003170', '099100317', '99-100317', '099-10031a', '١٠٠٣١٧']) {
    assert.equal(normalizeAccountNumber(bad), null, bad);
  }
  assert.equal(isBastionAccount('099-100317'), true);
  assert.equal(isBastionAccount('010-109001'), false);
});

test('the reference is trimmed, at most 140 code points, without control characters', () => {
  assert.deepEqual(checkDescription(''), ok(''));
  assert.deepEqual(checkDescription('  December share  '), ok('December share'));
  assert.deepEqual(checkDescription('x'.repeat(140)), ok('x'.repeat(140)));
  assert.deepEqual(checkDescription('😀'.repeat(140)), ok('😀'.repeat(140)));
  for (const bad of ['x'.repeat(141), 'line\nbreak', 'tab\t', 'nul\u0000']) {
    assert.equal(checkDescription(bad).ok, false, JSON.stringify(bad));
  }
});

test('the request body is exactly the four CMP-11 fields, built from the checked draft', () => {
  const checked = validateTransfer(
    { fromAccountId: 7, toAccountNumber: '100317', amount: '250.00', description: ' Rent ' },
    account,
  );
  assert.ok('draft' in checked);
  const body = toTransferRequest(checked.draft);
  assert.deepEqual(body, {
    fromAccountId: 7,
    toAccountNumber: '099-100317',
    amountCents: 25000,
    description: 'Rent',
  });
  assert.deepEqual(Object.keys(body), [
    'fromAccountId',
    'toAccountNumber',
    'amountCents',
    'description',
  ]);

  const wrong = validateTransfer(
    { fromAccountId: 7, toAccountNumber: 'x', amount: '', description: '\n' },
    account,
  );
  assert.ok('errors' in wrong);
  assert.deepEqual(Object.keys(wrong.errors).sort(), ['amount', 'description', 'toAccountNumber']);
});

test('the daily limit card: left is limit minus used, never below 0; the bar stays within 0–100%', () => {
  const summary = (limit: number, used: number) =>
    dailyLimitSummary({ ...account, dailyLimitCents: limit, dailyUsedCents: used });
  assert.deepEqual(summary(500000, 145000), { leftCents: 355000, usedPercent: 29 });
  assert.deepEqual(summary(500000, 0), { leftCents: 500000, usedPercent: 0 });
  assert.deepEqual(summary(0, 0), { leftCents: 0, usedPercent: 0 });
  assert.deepEqual(summary(0, 500), { leftCents: 0, usedPercent: 0 });
  assert.deepEqual(summary(1000, 5000), { leftCents: 0, usedPercent: 100 });
  assert.deepEqual(summary(1000, 1000), { leftCents: 0, usedPercent: 100 });
});
