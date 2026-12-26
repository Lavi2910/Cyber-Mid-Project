import {
  PROFILE_FIELD_LIMITS,
  PROFILE_HOSTNAME_LABEL,
  PROFILE_INVALID_CHARACTERS,
  PROFILE_PHONE,
} from '../../constants.ts';

export type Profile = {
  username: string;
  displayName: string;
  email: string;
  phone: string;
  address: string | null;
};

export type ProfileUpdate = Partial<Omit<Profile, 'username'>>;
export type ProfileField = keyof ProfileUpdate;
export type ProfileDraft = Record<ProfileField, string>;
export type ProfileErrors = Partial<ProfileDraft>;

export const PROFILE_FIELDS = ['displayName', 'email', 'phone', 'address'] as const;
export const INVALID_PROFILE_CHARACTERS_MESSAGE =
  'Use a single line without control characters or invalid Unicode.';

export const REQUIRED_FIELD_MESSAGES = {
  displayName: 'Enter a display name.',
  email: 'Enter an email address.',
  phone: 'Enter a phone number.',
};

function isOptionalText(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

export function parseProfile(value: unknown): Profile {
  const invalidResponse = 'Invalid profile response.';
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !['username', ...PROFILE_FIELDS].every((field) => Object.hasOwn(value, field))
  ) {
    throw new Error(invalidResponse);
  }

  const { username, displayName, email, phone, address } = value as Record<string, unknown>;
  if (
    typeof username !== 'string' ||
    typeof displayName !== 'string' ||
    typeof email !== 'string' ||
    typeof phone !== 'string' ||
    !isOptionalText(address)
  ) {
    throw new Error(invalidResponse);
  }
  return { username, displayName, email, phone, address };
}

export function profileDraft({ displayName, email, phone, address }: Profile): ProfileDraft {
  return {
    displayName,
    email,
    phone,
    address: address ?? '',
  };
}

function isValidEmail(value: string): boolean {
  const [local, domain, extra] = value.split('@');
  if (!local || !domain || extra !== undefined || /\s/u.test(value)) return false;

  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((label) => PROFILE_HOSTNAME_LABEL.test(label));
}

// Also used by sign up. Expects a trimmed, non-empty value.
export function fieldError(field: ProfileField, value: string): string | undefined {
  const limit = PROFILE_FIELD_LIMITS[field];
  if ([...value].length > limit) return `Use no more than ${limit} characters.`;
  if (field === 'email' && !isValidEmail(value))
    return 'Enter an email address like name@example.com.';
  if (field === 'phone' && !PROFILE_PHONE.test(value)) {
    return 'Use digits, spaces, periods, hyphens or parentheses, with an optional leading +.';
  }
}

type ProfileEdit =
  | { status: 'unchanged' }
  | { status: 'invalid'; errors: ProfileErrors }
  | { status: 'ready'; update: ProfileUpdate };

export function buildProfileUpdate(saved: Profile, draft: ProfileDraft): ProfileEdit {
  const update: ProfileUpdate = {};
  const errors: ProfileErrors = {};

  for (const field of PROFILE_FIELDS) {
    const raw = draft[field];
    // Skip untouched values first: legacy data is allowed in a read response.
    if (raw === (saved[field] ?? '')) continue;
    if (PROFILE_INVALID_CHARACTERS.test(raw)) {
      errors[field] = INVALID_PROFILE_CHARACTERS_MESSAGE;
      continue;
    }
    const value = raw.trim() || null;
    if (value === saved[field]) continue;
    if (value === null) {
      // Only the address can be cleared; the other fields are required.
      if (field === 'address') {
        update.address = null;
      } else {
        errors[field] = REQUIRED_FIELD_MESSAGES[field];
      }
      continue;
    }

    const error = fieldError(field, value);
    if (error) {
      errors[field] = error;
    } else {
      update[field] = value;
    }
  }

  if (Object.keys(errors).length > 0) return { status: 'invalid', errors };
  if (Object.keys(update).length > 0) return { status: 'ready', update };
  return { status: 'unchanged' };
}

function initialsFrom(value: string): string {
  return value
    .trim()
    .split(/\s+/u)
    .slice(0, 2)
    .map((word) => {
      const [first = ''] = word;
      if (PROFILE_INVALID_CHARACTERS.test(first)) return '';
      const [initial = ''] = first.toUpperCase();
      return initial;
    })
    .join('');
}

export function profileInitials({ displayName, username }: Profile): string {
  return initialsFrom(displayName) || initialsFrom(username) || '?';
}
