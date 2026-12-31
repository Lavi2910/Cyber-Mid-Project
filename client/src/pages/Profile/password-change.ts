import {
  NEW_PASSWORD_MAX_UTF8_BYTES,
  NEW_PASSWORD_MIN_CODE_POINTS,
  PASSWORD_CHANGE_ERRORS,
} from '../../constants.ts';
import { ApiError } from '../../lib/api.ts';

type PasswordChangeBody = { currentPassword: string; newPassword: string };
type PasswordDraft = PasswordChangeBody & { confirmPassword: string };
export type PasswordField = keyof PasswordDraft;
export type PasswordFieldErrors = Partial<PasswordDraft>;

function hasInvalidPasswordCharacters(value: string): boolean {
  // Check before UTF-8 encoding, which would replace a lone surrogate.
  return value.includes('\0') || /\p{Cs}/u.test(value);
}

type PasswordChange =
  | { status: 'invalid'; errors: PasswordFieldErrors }
  | { status: 'ready'; body: PasswordChangeBody };

// Also used by sign up.
export function newPasswordErrors(
  newPassword: string,
  confirmPassword: string,
): Pick<PasswordFieldErrors, 'newPassword' | 'confirmPassword'> {
  const errors: PasswordFieldErrors = {};

  if (!newPassword.trim()) {
    errors.newPassword = 'Enter a new password.';
  } else if (hasInvalidPasswordCharacters(newPassword)) {
    errors.newPassword = 'Use a password without NUL or invalid Unicode.';
  } else if ([...newPassword].length < NEW_PASSWORD_MIN_CODE_POINTS) {
    errors.newPassword = `Use at least ${NEW_PASSWORD_MIN_CODE_POINTS} characters.`;
  } else if (new TextEncoder().encode(newPassword).length > NEW_PASSWORD_MAX_UTF8_BYTES) {
    errors.newPassword = `Use no more than ${NEW_PASSWORD_MAX_UTF8_BYTES} UTF-8 bytes.`;
  }

  if (!confirmPassword.trim()) {
    errors.confirmPassword = 'Confirm your new password.';
  } else if (confirmPassword !== newPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return errors;
}

export function buildPasswordChange({
  currentPassword,
  newPassword,
  confirmPassword,
}: PasswordDraft): PasswordChange {
  const errors: PasswordFieldErrors = {};

  if (!currentPassword.trim()) {
    errors.currentPassword = 'Enter your current password.';
  } else if (hasInvalidPasswordCharacters(currentPassword)) {
    errors.currentPassword = 'Use a password without NUL or invalid Unicode.';
  }

  Object.assign(errors, newPasswordErrors(newPassword, confirmPassword));

  if (Object.keys(errors).length > 0) return { status: 'invalid', errors };
  return { status: 'ready', body: { currentPassword, newPassword } };
}

export function classifyPasswordChangeError(
  error: unknown,
): 'incorrectCurrentPassword' | 'signedOut' | 'rejected' | 'unconfirmed' {
  if (error instanceof ApiError) {
    if (error.status === 401) {
      if (error.message === PASSWORD_CHANGE_ERRORS.incorrectCurrentPassword)
        return 'incorrectCurrentPassword';
      if (error.message === PASSWORD_CHANGE_ERRORS.notLoggedIn) return 'signedOut';
    }
    if (
      error.status === 400 &&
      (error.message === PASSWORD_CHANGE_ERRORS.invalidChange ||
        error.message === PASSWORD_CHANGE_ERRORS.invalidJson)
    ) {
      return 'rejected';
    }
  }
  return 'unconfirmed';
}
