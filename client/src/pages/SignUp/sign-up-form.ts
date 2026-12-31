import { PROFILE_INVALID_CHARACTERS, USERNAME_PATTERN } from '../../constants.ts';
import { newPasswordErrors } from '../Profile/password-change.ts';
import {
  fieldError,
  INVALID_PROFILE_CHARACTERS_MESSAGE,
  REQUIRED_FIELD_MESSAGES,
} from '../Profile/profile-details.ts';

type SignUpBody = {
  displayName: string;
  username: string;
  email: string;
  phone: string;
  password: string;
};
export type SignUpDraft = SignUpBody & { confirmPassword: string };
export type SignUpErrors = Partial<SignUpDraft>;

type SignUpResult =
  { status: 'invalid'; errors: SignUpErrors } | { status: 'ready'; body: SignUpBody };

// Checks the form with the same rules as the server, so most mistakes never reach it.
export function buildSignUp(draft: SignUpDraft): SignUpResult {
  const body: SignUpBody = {
    displayName: draft.displayName.trim(),
    username: draft.username.trim(),
    email: draft.email.trim(),
    phone: draft.phone.trim(),
    // Spaces are a real part of a password, so it is sent as typed.
    password: draft.password,
  };
  const errors: SignUpErrors = {};

  for (const field of ['displayName', 'email', 'phone'] as const) {
    const value = body[field];
    let error: string | undefined;
    if (!value) error = REQUIRED_FIELD_MESSAGES[field];
    else if (PROFILE_INVALID_CHARACTERS.test(value)) error = INVALID_PROFILE_CHARACTERS_MESSAGE;
    else error = fieldError(field, value);
    if (error) errors[field] = error;
  }

  if (!USERNAME_PATTERN.test(body.username)) {
    errors.username = 'Use 3 to 30 lowercase letters, digits, periods, underscores or hyphens.';
  }

  const passwords = newPasswordErrors(draft.password, draft.confirmPassword);
  if (passwords.newPassword) errors.password = passwords.newPassword;
  if (passwords.confirmPassword) errors.confirmPassword = passwords.confirmPassword;

  if (Object.keys(errors).length > 0) return { status: 'invalid', errors };
  return { status: 'ready', body };
}
