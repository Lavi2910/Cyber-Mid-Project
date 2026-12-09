import type { ErrorRequestHandler, Request, Response } from 'express';
import {
  INCORRECT_CURRENT_PASSWORD,
  INVALID_PASSWORD_CHANGE,
  NEW_PASSWORD_MAX_UTF8_BYTES,
  NEW_PASSWORD_MIN_CODE_POINTS,
  PROFILE_FIELD_LIMITS,
  PROFILE_HOSTNAME_LABEL,
  PROFILE_INVALID_CHARACTERS,
  PROFILE_LINE_SEPARATOR,
  PROFILE_PHONE,
} from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { requiredText } from '../../lib/validate.ts';
import { getProfile, updatePassword, updateProfile } from './profile-service.ts';
import type { ProfileUpdate } from './profile-service.ts';

function isValidEmail(value: string): boolean {
  const [local, domain, extra] = value.split('@');
  if (!local || !domain || extra !== undefined || /\s/u.test(value)) return false;

  const labels = domain.split('.');
  return labels.length >= 2 && labels.every((label) => PROFILE_HOSTNAME_LABEL.test(label));
}

function parseUpdate(body: unknown): ProfileUpdate | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const fields = Object.entries(body as Record<string, unknown>);
  if (fields.length === 0) return null;

  const update: ProfileUpdate = {};
  for (const [key, raw] of fields) {
    if (!Object.hasOwn(PROFILE_FIELD_LIMITS, key)) return null;
    const field = key as keyof ProfileUpdate;
    if (
      raw !== null &&
      (typeof raw !== 'string' ||
        PROFILE_INVALID_CHARACTERS.test(raw) ||
        PROFILE_LINE_SEPARATOR.test(raw))
    ) {
      return null;
    }

    const value = raw?.trim();
    if (!value) {
      if (field === 'displayName') return null;
      update[field] = null;
      continue;
    }
    if ([...value].length > PROFILE_FIELD_LIMITS[field]) return null;
    if (field === 'email' && !isValidEmail(value)) return null;
    if (field === 'phone' && !PROFILE_PHONE.test(value)) return null;
    update[field] = value;
  }
  return update;
}

export async function readProfile(req: Request, res: Response): Promise<void> {
  const data = await getProfile(authenticatedUser(req).id);
  if (!data) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  // Express's automatic freshness handling must not turn a private GET into a 304.
  res.status(200).type('json').end(JSON.stringify({ data }));
}

export async function saveProfile(req: Request, res: Response): Promise<void> {
  const update = parseUpdate(req.body);
  if (!update) {
    res.status(400).json({ error: 'Invalid profile update' });
    return;
  }

  const data = await updateProfile(authenticatedUser(req).id, update);
  if (!data) {
    res.status(404).json({ error: 'Profile not found' });
    return;
  }
  res.status(200).json({ data });
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const body: unknown = req.body;
  if (
    !req.is('application/json') ||
    typeof body !== 'object' ||
    body === null ||
    Array.isArray(body) ||
    Object.keys(body).length !== 2
  ) {
    res.status(400).json({ error: INVALID_PASSWORD_CHANGE });
    return;
  }

  const currentPassword = requiredText(body, 'currentPassword');
  const newPassword = requiredText(body, 'newPassword');
  // Reject lone surrogates before byte counting can replace them with U+FFFD.
  if (
    currentPassword === null ||
    newPassword === null ||
    /\p{Cs}/u.test(currentPassword) ||
    /\p{Cs}/u.test(newPassword) ||
    Buffer.byteLength(newPassword, 'utf8') > NEW_PASSWORD_MAX_UTF8_BYTES ||
    [...newPassword].length < NEW_PASSWORD_MIN_CODE_POINTS
  ) {
    res.status(400).json({ error: INVALID_PASSWORD_CHANGE });
    return;
  }

  if (!(await updatePassword(authenticatedUser(req).id, currentPassword, newPassword))) {
    res.status(401).json({ error: INCORRECT_CURRENT_PASSWORD });
    return;
  }
  res.status(204).end();
}

const PASSWORD_PARSER_INPUT_ERRORS = new Set([
  'charset.unsupported',
  'encoding.unsupported',
  'entity.too.large',
  'request.aborted',
  'request.size.invalid',
]);

// Placed before auth so only parser errors can be classified as bad input here.
export const handlePasswordParserError: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if (error instanceof SyntaxError && 'type' in error && error.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON' });
    return;
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    (('type' in error &&
      typeof error.type === 'string' &&
      PASSWORD_PARSER_INPUT_ERRORS.has(error.type)) ||
      ('code' in error && (error.code === 'Z_DATA_ERROR' || error.code === 'Z_BUF_ERROR')))
  ) {
    res.status(400).json({ error: INVALID_PASSWORD_CHANGE });
    return;
  }
  next(error);
};

// Never let shared logging see credential-bearing parser, auth or query errors.
export const sanitizePasswordError: ErrorRequestHandler = (_error, _req, _res, next) => {
  next(new Error('Password change request failed'));
};
