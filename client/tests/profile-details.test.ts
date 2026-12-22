import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildProfileUpdate,
  parseProfile,
  profileDraft,
  profileInitials,
  PROFILE_FIELDS,
} from '../src/pages/Profile/profile-details.ts';

const saved = {
  username: 'dana.k',
  displayName: 'Dana Katz',
  email: 'Dana@Example.com',
  phone: '+972 (54) 123-4567',
  address: '1 Main St.',
};
const noAddress = { ...saved, address: null };
const legacy = {
  ...saved,
  displayName: '',
  email: 'not-an-email',
  phone: 'legacy extension',
  address: 'Floor 2\nUnit B',
};

test('parses only the five public properties of a profile', () => {
  assert.deepEqual(parseProfile({ ...saved, id: 1, role: 'admin', status: 'locked' }), saved);
});

test('parses a null address and turns it into an empty draft input', () => {
  assert.deepEqual(parseProfile(noAddress), noAddress);
  assert.deepEqual(profileDraft(noAddress), { ...profileDraft(saved), address: '' });
});

test('rejects malformed profile results, including arrays with the right properties', () => {
  const malformed = [undefined, null, 1, 'profile', [], Object.assign([], saved), { data: saved }];
  for (const response of malformed) {
    assert.throws(() => parseProfile(response), /Invalid profile response/);
  }
});

test('requires each own profile property and checks its type', () => {
  for (const field of ['username', ...PROFILE_FIELDS]) {
    const missing: Partial<typeof saved> = { ...saved };
    delete missing[field];
    assert.throws(() => parseProfile(missing), /Invalid profile response/);
    for (const value of [undefined, 0, false, [], {}]) {
      assert.throws(() => parseProfile({ ...saved, [field]: value }), /Invalid profile response/);
    }
  }
  assert.throws(() => parseProfile({ ...saved, username: null }), /Invalid profile response/);
  for (const field of ['displayName', 'email', 'phone']) {
    assert.throws(() => parseProfile({ ...saved, [field]: null }), /Invalid profile response/);
  }
  assert.throws(() => parseProfile(Object.create(saved)), /Invalid profile response/);
});

test('reads legacy values without write validation or normalization', () => {
  assert.deepEqual(parseProfile(legacy), legacy);
});

test('produces no update for unchanged or equivalent normalized input', () => {
  assert.deepEqual(buildProfileUpdate(saved, profileDraft(saved)), { status: 'unchanged' });
  assert.deepEqual(buildProfileUpdate(noAddress, profileDraft(noAddress)), {
    status: 'unchanged',
  });
  assert.deepEqual(
    buildProfileUpdate(saved, { ...profileDraft(saved), displayName: '  Dana Katz ' }),
    { status: 'unchanged' },
  );
  assert.deepEqual(buildProfileUpdate(noAddress, { ...profileDraft(noAddress), address: ' ' }), {
    status: 'unchanged',
  });
});

test('sends a single changed field and ignores unrelated draft properties', () => {
  const draft = {
    ...profileDraft(saved),
    address: '  Apt #4,  Main St. ',
    username: 'other',
    id: 2,
  };
  assert.deepEqual(buildProfileUpdate(saved, draft), {
    status: 'ready',
    update: { address: 'Apt #4,  Main St.' },
  });
});

test('sends multiple changed fields without changing case, punctuation or interior spacing', () => {
  const draft = {
    ...profileDraft(saved),
    displayName: '  Dana  K. ',
    email: '  Dana+Bills@Bank.Example  ',
    phone: ' +972 (52)  42.42 ',
  };
  assert.deepEqual(buildProfileUpdate(saved, draft), {
    status: 'ready',
    update: {
      displayName: 'Dana  K.',
      email: 'Dana+Bills@Bank.Example',
      phone: '+972 (52)  42.42',
    },
  });
});

test('explicitly clears a populated address with null', () => {
  const draft = { ...profileDraft(saved), address: ' ' };
  assert.deepEqual(buildProfileUpdate(saved, draft), {
    status: 'ready',
    update: { address: null },
  });
});

test('rejects clearing a display name, email or phone', () => {
  const messages = {
    displayName: 'Enter a display name.',
    email: 'Enter an email address.',
    phone: 'Enter a phone number.',
  };
  for (const [field, message] of Object.entries(messages)) {
    for (const value of ['', '  ']) {
      const edit = buildProfileUpdate(saved, { ...profileDraft(saved), [field]: value });
      assert.deepEqual(edit, { status: 'invalid', errors: { [field]: message } }, field);
    }
  }
});

test('accepts server-compatible email local parts and hostname labels', () => {
  for (const email of ['𐐷!@Bank-1.Example', 'a,b@x.y', `a@${'x'.repeat(63)}.com`]) {
    assert.deepEqual(buildProfileUpdate(saved, { ...profileDraft(saved), email }), {
      status: 'ready',
      update: { email },
    });
  }
});

test('rejects email whitespace, extra at signs and invalid hostname labels', () => {
  for (const email of [
    'local name@example.com',
    'a b@example.com',
    '@example.com',
    'name@',
    'name@@example.com',
    'name@localhost',
    'name@.example.com',
    'name@example.com.',
    'name@-example.com',
    'name@example-.com',
    'name@under_score.com',
    'name@éxample.com',
    `name@${'a'.repeat(64)}.com`,
  ]) {
    const edit = buildProfileUpdate(saved, { ...profileDraft(saved), email });
    assert.ok(edit.status === 'invalid' && edit.errors.email, email);
  }
});

test('matches the backend phone pattern, including its ASCII digit requirement', () => {
  for (const phone of ['0', '+(972)  50.555-1234']) {
    assert.deepEqual(buildProfileUpdate(saved, { ...profileDraft(saved), phone }), {
      status: 'ready',
      update: { phone },
    });
  }
  for (const phone of ['+', '()- .', '++123', '12+3', '123x04', '٠١٢', '１２３', '1 2']) {
    const edit = buildProfileUpdate(saved, { ...profileDraft(saved), phone });
    assert.ok(edit.status === 'invalid' && edit.errors.phone, phone);
  }
});

test('accepts the exact code-point limits after trimming and rejects one over', () => {
  const limits = [
    { field: 'displayName', limit: 100, char: '𐐷', suffix: '' },
    { field: 'email', limit: 254, char: '😀', suffix: '@example.com' },
    { field: 'phone', limit: 32, char: '1', suffix: '' },
    { field: 'address', limit: 500, char: '😀', suffix: '' },
  ] as const;
  for (const { field, limit, char, suffix } of limits) {
    const value = char.repeat(limit - suffix.length) + suffix;
    assert.deepEqual(buildProfileUpdate(saved, { ...profileDraft(saved), [field]: ` ${value} ` }), {
      status: 'ready',
      update: { [field]: value },
    });
    const edit = buildProfileUpdate(saved, { ...profileDraft(saved), [field]: char + value });
    assert.deepEqual(edit, {
      status: 'invalid',
      errors: { [field]: `Use no more than ${limit} characters.` },
    });
  }
});

test('rejects controls, line separators and unpaired surrogates before trimming', () => {
  for (const code of [
    0x00, 0x09, 0x0a, 0x0d, 0x1f, 0x7f, 0x85, 0x9f, 0x2028, 0x2029, 0xd800, 0xdc00,
  ]) {
    const forbidden = String.fromCharCode(code);
    for (const field of PROFILE_FIELDS) {
      const draft = { ...profileDraft(saved), [field]: ` ${forbidden}${saved[field]} ` };
      const edit = buildProfileUpdate(saved, draft);
      assert.ok(
        edit.status === 'invalid' && edit.errors[field],
        `${field}: U+${code.toString(16)}`,
      );
    }
    const attemptedClear = buildProfileUpdate(saved, {
      ...profileDraft(saved),
      email: ` ${forbidden} `,
    });
    assert.ok(attemptedClear.status === 'invalid' && attemptedClear.errors.email);
  }
});

test('returns no partial request if any changed field is invalid', () => {
  const draft = { ...profileDraft(saved), displayName: 'New Name', email: 'nope', phone: '+' };
  const edit = buildProfileUpdate(saved, draft);
  assert.equal(edit.status, 'invalid');
  assert.ok(edit.status === 'invalid' && edit.errors.email && edit.errors.phone);
  assert.ok(!Object.hasOwn(edit, 'update'));
});

test('untouched invalid legacy fields do not block an unrelated edit or get overwritten', () => {
  assert.deepEqual(buildProfileUpdate(legacy, profileDraft(legacy)), { status: 'unchanged' });
  assert.deepEqual(buildProfileUpdate(legacy, { ...profileDraft(legacy), phone: '123-456' }), {
    status: 'ready',
    update: { phone: '123-456' },
  });
  assert.deepEqual(
    buildProfileUpdate(legacy, { ...profileDraft(legacy), email: ' not-an-email ' }),
    {
      status: 'unchanged',
    },
  );
});

test('takes initials from at most two saved words without splitting Unicode code points', () => {
  assert.equal(profileInitials(saved), 'DK');
  assert.equal(profileInitials({ ...saved, displayName: '  𐐷ari　😀name Extra ' }), '𐐏😀');
  assert.equal(profileInitials({ ...saved, displayName: 'Dana' }), 'D');
});

test('falls back to the username or a placeholder when no initials exist', () => {
  assert.equal(profileInitials({ ...saved, displayName: '  ' }), 'D');
  assert.equal(profileInitials({ ...saved, displayName: '\u0085' }), 'D');
  assert.equal(profileInitials({ ...saved, displayName: '', username: '𐐷-user' }), '𐐏');
  assert.equal(profileInitials({ ...saved, displayName: '', username: ' ' }), '?');
});
