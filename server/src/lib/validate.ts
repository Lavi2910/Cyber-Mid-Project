import { NEW_PASSWORD_MAX_UTF8_BYTES, NEW_PASSWORD_MIN_CODE_POINTS } from '../constants.ts';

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

// The rules for any new password (specs/password-change.md).
export function isValidNewPassword(password: string): boolean {
  return (
    // UTF-8 encoding would replace lone surrogates rather than preserve them.
    !/\p{Cs}/u.test(password) &&
    Buffer.byteLength(password, 'utf8') <= NEW_PASSWORD_MAX_UTF8_BYTES &&
    [...password].length >= NEW_PASSWORD_MIN_CODE_POINTS
  );
}
