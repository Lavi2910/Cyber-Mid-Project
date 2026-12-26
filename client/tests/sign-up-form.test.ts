import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSignUp } from '../src/pages/SignUp/sign-up-form.ts';

const draft = {
  displayName: 'Noa Bar',
  username: 'noa.b',
  email: 'noa@example.com',
  phone: '+972 50-555-0100',
  password: ' secret ',
  confirmPassword: ' secret ',
};

test('trims the details, keeps the password as typed and leaves out the confirmation', () => {
  assert.deepEqual(buildSignUp({ ...draft, displayName: ' Noa Bar ', username: ' noa.b ' }), {
    status: 'ready',
    body: {
      displayName: 'Noa Bar',
      username: 'noa.b',
      email: 'noa@example.com',
      phone: '+972 50-555-0100',
      password: ' secret ',
    },
  });
});

test('an empty form shows an error for every field', () => {
  const result = buildSignUp({
    displayName: '',
    username: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });
  assert.equal(result.status, 'invalid');
  assert.deepEqual(
    result.status === 'invalid' && Object.keys(result.errors).sort(),
    Object.keys(draft).sort(),
  );
});

test('each bad value shows an error on its own field only', () => {
  const badValues = [
    ['displayName', 'a'.repeat(101)],
    ['displayName', 'Noa\u0007Bar'],
    ['username', 'ab'],
    ['username', 'Noa.B'],
    ['username', 'a'.repeat(31)],
    ['email', 'noa@example'],
    ['phone', 'call me'],
    ['confirmPassword', 'different'],
  ];
  for (const [field, value] of badValues) {
    const result = buildSignUp({ ...draft, [field]: value });
    assert.equal(result.status, 'invalid', `${field}: ${value}`);
    assert.deepEqual(result.status === 'invalid' && Object.keys(result.errors), [field]);
  }
});

test('a short password is refused', () => {
  const result = buildSignUp({ ...draft, password: 'abc', confirmPassword: 'abc' });
  assert.deepEqual(result, {
    status: 'invalid',
    errors: { password: 'Use at least 4 characters.' },
  });
});
