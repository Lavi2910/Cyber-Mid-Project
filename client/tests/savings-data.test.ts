import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dollarsToCents,
  earlyPenaltyCents,
  parseCurrentAccounts,
  parseSavings,
} from '../src/pages/Savings/savings-data.ts';

const entry = {
  id: 1,
  accountId: 2,
  name: 'House',
  plan: 'fixed',
  maturityDate: '2027-12-31',
  balanceCents: 250000,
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

test('parses exact cents and rounds a five percent penalty up', () => {
  assert.equal(dollarsToCents('0.00', true), 0);
  assert.equal(dollarsToCents('12.34'), 1234);
  assert.equal(dollarsToCents('0.001'), null);
  assert.equal(earlyPenaltyCents(1), 1);
  assert.equal(earlyPenaltyCents(250000), 12500);
});
