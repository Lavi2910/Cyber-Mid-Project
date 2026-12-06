import { requireBoolean, requireEnv, requirePositiveNumber } from './lib/env.ts';

// Server settings from env vars, read once, so the rest of the code never touches process.env.
// (The database URL is read in lib/db.ts, so the migrate script needs only that one.)
export const config = {
  port: Number(requireEnv('PORT')),
  clientOrigin: requireEnv('CLIENT_ORIGIN'),
  // Empty means no dev user: only real login works.
  devUserId: process.env.DEV_USER_ID ? Number(process.env.DEV_USER_ID) : null,
  sessionTtlHours: requirePositiveNumber('SESSION_TTL_HOURS'),
  rememberMeDays: requirePositiveNumber('REMEMBER_ME_DAYS'),
  // Secure cookies are only sent over https, so local http needs 'false'.
  cookieSecure: requireBoolean('COOKIE_SECURE'),
};
