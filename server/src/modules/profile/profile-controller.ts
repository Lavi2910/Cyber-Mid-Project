import type { Request, Response } from 'express';
import {
  PROFILE_FIELD_LIMITS,
  PROFILE_HOSTNAME_LABEL,
  PROFILE_INVALID_CHARACTERS,
  PROFILE_LINE_SEPARATOR,
  PROFILE_PHONE,
} from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { getProfile, updateProfile } from './profile-service.ts';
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
