import type { CookieOptions, Request, Response } from 'express';
import { config } from '../../config.ts';
import { SESSION_COOKIE_NAME } from '../../constants.ts';
import { authenticatedUser, sessionIdFromCookie, type AuthUser } from '../../lib/auth.ts';
import { requiredText } from '../../lib/validate.ts';
import * as authService from './auth-service.ts';

// Logout must clear the cookie with the same options it was set with.
const cookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  path: '/',
  secure: config.cookieSecure,
};

// The customer portal only lets customers in, the admin portal only admins.
function portalRole(portal: unknown): AuthUser['role'] | null {
  return portal === 'customer' || portal === 'admin' ? portal : null;
}

export async function login(req: Request, res: Response): Promise<void> {
  const body: unknown = req.body;
  const username = requiredText(body, 'username');
  const password = requiredText(body, 'password');
  if (username === null || password === null) {
    res.status(400).json({ error: 'Username and password are required' });
    return;
  }

  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const role = portalRole(fields.portal);
  if (role === null) {
    res.status(400).json({ error: 'Invalid portal' });
    return;
  }
  const remember = fields.remember === true;

  const user = await authService.findUserByLogin(username, password, role);
  if (!user) {
    res.status(401).json({ error: 'Wrong username or password' });
    return;
  }

  const sessionId = await authService.createSession(user.id, remember);
  // Without "Keep me logged in" there is no maxAge, so the browser drops the cookie when it closes.
  const maxAge = remember ? authService.sessionLifetimeMs(true) : undefined;
  res.cookie(SESSION_COOKIE_NAME, sessionId, { ...cookieOptions, maxAge });
  res.json({ data: { user } });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const sessionId = sessionIdFromCookie(req);
  if (sessionId !== null) {
    await authService.deleteSession(sessionId);
  }
  res.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
  res.status(204).end();
}

export function me(req: Request, res: Response): void {
  res.json({ data: { user: authenticatedUser(req) } });
}
