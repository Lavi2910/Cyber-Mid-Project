import {
  NEW_PASSWORD_MAX_UTF8_BYTES,
  NEW_PASSWORD_MIN_CODE_POINTS,
  PROFILE_FIELD_LIMITS,
  PROFILE_HOSTNAME_LABEL,
  PROFILE_INVALID_CHARACTERS,
  PROFILE_PHONE,
} from '../constants.ts';

export function parsePositiveId(value: string, maxId = Number.MAX_SAFE_INTEGER): number | null {
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= maxId ? id : null;
}

export function requiredText(input: unknown, key: string): string | null {
  if (typeof input !== 'object' || input === null || !Object.hasOwn(input, key)) return null;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() && !value.includes('\0') ? value : null;
}

function isValidEmail(value: string): boolean {
  const [local, domain, extra] = value.split('@');
  if (!local || !domain || extra !== undefined || /\s/u.test(value)) return false;

  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((label) => PROFILE_HOSTNAME_LABEL.test(label));
}

// Shared by Profile and sign up. Expects a trimmed, non-empty value.
export function isValidProfileValue(
  field: keyof typeof PROFILE_FIELD_LIMITS,
  value: string,
): boolean {
  if (PROFILE_INVALID_CHARACTERS.test(value)) return false;
  if ([...value].length > PROFILE_FIELD_LIMITS[field]) return false;
  if (field === 'email') return isValidEmail(value);
  if (field === 'phone') return PROFILE_PHONE.test(value);
  return true;
}

// Shared by change password, reset password and sign up. Blank and NUL values are already refused by requiredText.
export function isValidNewPassword(value: string): boolean {
  // UTF-8 encoding would replace lone surrogates rather than preserve them.
  return (
    !/\p{Cs}/u.test(value) &&
    Buffer.byteLength(value, 'utf8') <= NEW_PASSWORD_MAX_UTF8_BYTES &&
    [...value].length >= NEW_PASSWORD_MIN_CODE_POINTS
  );
}
