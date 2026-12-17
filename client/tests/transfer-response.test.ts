import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTransferResponse } from '../src/pages/Transfer/transfer-response.ts';

const ref = 'TX-3b241101-e2bb-4255-8caf-4136c566a962';

test('accepts a valid transfer response', () => {
  assert.deepEqual(parseTransferResponse({ ref, balanceAfterCents: 25000 }), {
    ref,
    balanceAfterCents: 25000,
  });
});

test('accepts zero and maximum safe integer balances', () => {
  for (const balanceAfterCents of [0, Number.MAX_SAFE_INTEGER]) {
    assert.deepEqual(parseTransferResponse({ ref, balanceAfterCents }), { ref, balanceAfterCents });
  }
});

test('rejects missing or malformed response data', () => {
  for (const data of [
    undefined,
    null,
    [],
    {},
    true,
    123,
    'success',
    { ref },
    { balanceAfterCents: 100 },
  ]) {
    assert.throws(() => parseTransferResponse(data), /Invalid transfer response/);
  }
});

test('rejects invalid transfer references', () => {
  for (const invalidRef of [
    null,
    123,
    '',
    'TX-123',
    'invalid-reference',
    '3b241101-e2bb-4255-8caf-4136c566a962',
    'TX-3b241101-e2bb-1255-8caf-4136c566a962',
    'TX-3b241101-e2bb-4255-7caf-4136c566a962',
  ]) {
    assert.throws(
      () =>
        parseTransferResponse({
          ref: invalidRef,
          balanceAfterCents: 100,
        }),
      /Invalid transfer response/,
    );
  }
});

test('rejects invalid monetary balances', () => {
  for (const balanceAfterCents of [
    -1,
    0.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '100',
    null,
    undefined,
    true,
  ]) {
    assert.throws(
      () => parseTransferResponse({ ref, balanceAfterCents }),
      /Invalid transfer response/,
    );
  }
});
