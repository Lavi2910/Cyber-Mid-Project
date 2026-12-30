import { ApiError } from '../src/lib/api.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dollarsToCents,
  parseCurrentAccounts,
  parseSavings,
  savingsOutcomeUnknown,
  verifyOpening,
  verifyMovement,
} from '../src/pages/Savings/savings-data.ts';

const entry = {
  id: 1,
  accountId: 2,
  name: 'House',
  plan: 'fixed',
  maturityDate: '2027-12-31',
  balanceCents: 250000,
  penaltyCents: 12500,
  status: 'active',
  createdAt: '2026-12-22T10:00:00.000Z',
  redeemedAt: null,
};

test('validates savings and keeps only current funding accounts', () => {
  assert.deepEqual(parseSavings([entry]), [entry]);
  assert.deepEqual(
    parseCurrentAccounts([
      { id: 4, type: 'current', numberLast4: '0245', balanceCents: 1000 },
      { id: 5, type: 'savings', numberLast4: '0388', balanceCents: 2000 },
      { id: 6, type: 'credit_card', numberLast4: '4821', balanceCents: -100 },
    ]),
    [{ id: 4, numberLast4: '0245', balanceCents: 1000 }],
  );
});

test('rejects malformed savings payloads', () => {
  for (const value of [null, {}, [{ ...entry, id: 0 }], [{ ...entry, plan: 'unknown' }]]) {
    assert.throws(() => parseSavings(value), /Invalid savings response/);
  }
});

test('parses exact cents', () => {
  assert.equal(dollarsToCents('0.00', true), 0);
  assert.equal(dollarsToCents('12.34'), 1234);
  assert.equal(dollarsToCents('0.001'), null);
});

test('savings writes require valid data before clearing inputs', () => {
  const ref = 'TX-12345678-1234-4123-8123-123456789abc';
  const opening = (value: unknown) =>
    verifyOpening(value, entry.balanceCents, 'fixed', entry.name, entry.maturityDate);
  for (const value of [undefined, null, {}, { ref }]) {
    assert.throws(() => opening(value));
    assert.throws(() => verifyMovement(value));
  }
  opening({ ref, savings: entry });
  assert.throws(() => opening({ ref: null, savings: entry }));
  const movement = { ref, currentBalanceCents: 500, savingsBalanceCents: 0 };
  verifyMovement(movement);
  const terms = { amount: 100, plan: 'fixed', penaltyCents: 5 } as const;
  const result = {
    ...movement,
    redeemedCents: 100,
    creditedCents: 95,
    penaltyCents: 5,
    status: 'redeemed',
  };
  verifyMovement(result, terms);
  assert.throws(() => verifyMovement(movement, terms));
  assert.throws(() => verifyMovement({ ...result, creditedCents: 100 }, terms));
});

test('accepts server fee without consulting the browser clock and rejects a changed fee', () => {
  const [preview] = parseSavings([{ ...entry, maturityDate: '2000-01-01' }]);
  assert.equal(preview.penaltyCents, 12500);
  assert.throws(() => parseSavings([{ ...entry, penaltyCents: undefined }]));
  const receipt = {
    ref: 'TX-12345678-1234-4123-8123-123456789abc',
    currentBalanceCents: 250000,
    savingsBalanceCents: 0,
    redeemedCents: 250000,
    creditedCents: 250000,
    penaltyCents: 0,
    status: 'redeemed',
  };
  assert.throws(() =>
    verifyMovement(receipt, {
      amount: preview.balanceCents,
      plan: preview.plan,
      penaltyCents: preview.penaltyCents,
    }),
  );
  verifyMovement(
    { ...receipt, ref: null, redeemedCents: 0, creditedCents: 0 },
    { amount: 0, plan: 'flexible', penaltyCents: 0 },
  );
});

test('lost responses, server errors and unverifiable successes require fresh balances', () => {
  for (const status of [0, 200, 408, 500, 503]) {
    assert.equal(savingsOutcomeUnknown(new ApiError('Unconfirmed', status)), true);
  }
  assert.equal(savingsOutcomeUnknown(new Error('Invalid savings response')), true);
});

test('explicit savings rejections are distinguishable from lost responses', () => {
  for (const status of [400, 401, 403, 404, 409]) {
    assert.equal(savingsOutcomeUnknown(new ApiError('Rejected', status)), false);
  }
});
