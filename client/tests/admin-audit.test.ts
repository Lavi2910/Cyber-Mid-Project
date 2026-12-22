import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAuditEntries } from '../src/pages/Admin/admin-audit-data.ts';

const validEntry = {
  id: 7,
  actorUsername: 'admin',
  event: 'login.succeeded',
  createdAt: '2026-12-16T10:00:00.000Z',
};

test('accepts named and anonymous audit entries', () => {
  const entries = [validEntry, { ...validEntry, id: 8, actorUsername: null }];
  assert.deepEqual(parseAuditEntries(entries), entries);
});

test('rejects malformed audit responses before rendering', () => {
  for (const value of [
    undefined,
    null,
    {},
    [validEntry, { ...validEntry, id: 0 }],
    [{ ...validEntry, actorUsername: 1 }],
    [{ ...validEntry, event: null }],
    [{ ...validEntry, createdAt: 'not-a-date' }],
    [{ ...validEntry, createdAt: '1' }],
    [{ ...validEntry, createdAt: '2026-02-30T10:00:00.000Z' }],
  ]) {
    assert.throws(() => parseAuditEntries(value), /invalid audit log/);
  }
});
