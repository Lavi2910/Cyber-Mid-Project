import assert from 'node:assert/strict';
import { env } from 'node:process';
import { test } from 'node:test';
import {
  formatStatementMonth,
  parseStatements,
  statementFilename,
  statementsForAccount,
} from '../src/pages/Transactions/statements.ts';

const statement = { id: 42, accountId: 2_147_483_647, month: '2024-02-01' };
const invalidResponse = /Invalid statements response/;

test('accepts empty lists and preserves ordered, distinct statements for the same month', () => {
  const rows = [
    { ...statement, id: 2_147_483_647 },
    statement,
    { ...statement, id: 1, month: '0001-01-01' },
  ];
  assert.deepEqual(parseStatements([]), []);
  assert.deepEqual(parseStatements(rows), rows);
});

test('rejects malformed lists, missing fields, and duplicate statement IDs', () => {
  for (const value of [
    undefined,
    null,
    { data: [statement] },
    [null],
    [{ id: 1, month: statement.month }],
    [statement, { ...statement, accountId: 1 }],
    Array(1),
  ]) {
    assert.throws(() => parseStatements(value), invalidResponse);
  }
});

test('requires both IDs to be positive PostgreSQL integers', () => {
  for (const invalidId of [0, -1, 1.5, NaN, Infinity, 2_147_483_648, '42']) {
    assert.throws(() => parseStatements([{ ...statement, id: invalidId }]), invalidResponse);
    assert.throws(() => parseStatements([{ ...statement, accountId: invalidId }]), invalidResponse);
  }
});

test('rejects invalid and noncanonical first-of-month dates', () => {
  for (const month of [
    null,
    '0000-01-01',
    '2024-00-01',
    '2024-13-01',
    '2024-02-29',
    '2024-2-01',
    '2024-02-01\n',
    '2024-02-01T00:00:00Z',
    '../../01',
  ]) {
    assert.throws(() => parseStatements([{ ...statement, month }]), invalidResponse);
  }
});

test('formats English month labels without a timezone shift', async () => {
  const originalTimezone = env.TZ;
  try {
    // Reinitialize the formatter in each host timezone before formatting midnight UTC.
    env.TZ = 'Pacific/Honolulu';
    const west = await import('../src/pages/Transactions/statements.ts?west');
    env.TZ = 'Pacific/Kiritimati';
    const east = await import('../src/pages/Transactions/statements.ts?east');
    assert.equal(west.formatStatementMonth(statement.month), 'February 2024');
    assert.equal(east.formatStatementMonth(statement.month), 'February 2024');
    assert.equal(formatStatementMonth('2023-12-01'), 'December 2023');
  } finally {
    if (originalTimezone === undefined) delete env.TZ;
    else env.TZ = originalTimezone;
  }
});

test('builds safe filenames from validated months and IDs only', () => {
  const [validated] = parseStatements([{ ...statement, filename: '../not-a-statement.pdf' }]);
  assert.equal(statementFilename(validated), 'statement-2024-02-42.pdf');
  const [boundary] = parseStatements([{ ...statement, id: 2_147_483_647, month: '0001-01-01' }]);
  assert.equal(statementFilename(boundary), 'statement-0001-01-2147483647.pdf');
});

test('validates every row before filtering by the current account', () => {
  const savings = { ...statement, id: 43, accountId: 2 };
  assert.deepEqual(statementsForAccount([savings, statement], statement.accountId), [statement]);
  assert.deepEqual(statementsForAccount([savings], statement.accountId), []);
  assert.throws(
    () => statementsForAccount([{ ...savings, month: 'invalid' }, statement], statement.accountId),
    invalidResponse,
  );
});
