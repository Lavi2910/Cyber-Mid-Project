import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/lib/api.ts';
import {
  buildPasswordChange,
  classifyPasswordChangeError,
} from '../src/pages/Profile/password-change.ts';

function change(currentPassword: string, newPassword: string, confirmPassword = newPassword) {
  return buildPasswordChange({ currentPassword, newPassword, confirmPassword });
}

test('requires all three fields, rejecting missing or whitespace-only values', () => {
  for (const value of ['', ' \t\u00a0']) {
    const result = change(value, value);
    assert.equal(result.status, 'invalid');
    assert.deepEqual(Object.keys(result.errors), [
      'currentPassword',
      'newPassword',
      'confirmPassword',
    ]);
  }
});

test('accepts a short current password and a four-character lowercase new password', () => {
  assert.equal(change('x', 'abcd').status, 'ready');
  assert.equal(change('x', 'abc').status, 'invalid');
});

test('allows exact reuse without composition rules', () => {
  assert.equal(change('aaaa', 'aaaa').status, 'ready');
});

test('counts supplementary characters as one code point each', () => {
  assert.equal(change('x', '😀'.repeat(4)).status, 'ready');
  const result = change('x', '😀'.repeat(3));
  assert.equal(result.status, 'invalid');
  assert.equal(result.errors.newPassword, 'Use at least 4 characters.');
});

test('accepts exactly 72 UTF-8 bytes for the new password but not 73', () => {
  const limit = 'é'.repeat(36);
  assert.equal(change('x', limit).status, 'ready');
  const result = change('x', limit + 'x');
  assert.equal(result.status, 'invalid');
  assert.equal(result.errors.newPassword, 'Use no more than 72 UTF-8 bytes.');
});

test('does not cap a legacy current password at 72 bytes', () => {
  const currentPassword = 'é'.repeat(37);
  assert.deepEqual(change(currentPassword, 'abcd'), {
    status: 'ready',
    body: { currentPassword, newPassword: 'abcd' },
  });
});

for (const [label, character] of [
  ['NUL', '\0'],
  ['a lone high surrogate', '\ud800'],
  ['a lone low surrogate', '\udc00'],
]) {
  test(`rejects ${label} in either submitted password`, () => {
    const value = `abcd${character}`;
    const currentInvalid = change(value, 'abcd');
    assert.equal(currentInvalid.status, 'invalid');
    assert.deepEqual(Object.keys(currentInvalid.errors), ['currentPassword']);

    const newInvalid = change('x', value);
    assert.equal(newInvalid.status, 'invalid');
    assert.deepEqual(Object.keys(newInvalid.errors), ['newPassword']);
  });
}

test('preserves valid spaces, case, Unicode representation and permitted controls in the body', () => {
  const currentPassword = ' é\tZ ';
  const newPassword = ' e\u0301\tX ';
  assert.deepEqual(change(currentPassword, newPassword), {
    status: 'ready',
    body: { currentPassword, newPassword },
  });
});

test('requires exact confirmation, even for canonically equivalent or trimmed strings', () => {
  for (const confirmation of [' éAb ', 'e\u0301Ab', ' e\u0301ab ']) {
    const result = change('x', ' e\u0301Ab ', confirmation);
    assert.equal(result.status, 'invalid');
    assert.equal(result.errors.confirmPassword, 'Passwords do not match.');
  }
});

test('classifies only the exact wrong-password and signed-out 401 messages', () => {
  assert.equal(
    classifyPasswordChangeError(new ApiError('Current password is incorrect', 401)),
    'incorrectCurrentPassword',
  );
  assert.equal(classifyPasswordChangeError(new ApiError('Not logged in', 401)), 'signedOut');
  for (const message of ['Unknown failure', 'Not logged in ', 'Something went wrong']) {
    assert.equal(classifyPasswordChangeError(new ApiError(message, 401)), 'unconfirmed');
  }
});

test('recognizes only the two contracted validation rejections', () => {
  for (const message of ['Invalid password change', 'Invalid JSON']) {
    assert.equal(classifyPasswordChangeError(new ApiError(message, 400)), 'rejected');
  }
  assert.equal(classifyPasswordChangeError(new ApiError('Other bad request', 400)), 'unconfirmed');
});

test('leaves network, unexpected and wrong-status outcomes unconfirmed', () => {
  for (const error of [
    new ApiError('Cannot reach the server', 0),
    new ApiError('Unexpected response status', 200),
    new ApiError('Not logged in', 500),
    new ApiError('Invalid JSON', 401),
    new Error('Current password is incorrect'),
    null,
  ]) {
    assert.equal(classifyPasswordChangeError(error), 'unconfirmed');
  }
});
