import type { CookieOptions, Request, Response } from 'express';
import { config } from '../../config.ts';
import { audit } from '../../lib/audit.ts';
import { SESSION_COOKIE_NAME, USERNAME_PATTERN } from '../../constants.ts';
import { authenticatedUser, sessionIdFromCookie, type AuthUser } from '../../lib/auth.ts';
import { isValidNewPassword, isValidProfileValue, requiredText } from '../../lib/validate.ts';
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

// Creates the session and sets the sid cookie. Used by login and sign up.
async function startSession(
  req: Request,
  res: Response,
  userId: number,
  remember: boolean,
): Promise<void> {
  // Logging in again in the same browser replaces its cookie, so drop the old session too.
  const previousSessionId = sessionIdFromCookie(req);
  if (previousSessionId !== null) {
    await authService.deleteSession(previousSessionId);
  }

  const sessionId = await authService.createSession(userId, remember);
  // Without "Keep me logged in" there is no maxAge, so the browser drops the cookie when it closes.
  const maxAge = remember ? authService.sessionLifetimeMs(true) : undefined;
  res.cookie(SESSION_COOKIE_NAME, sessionId, { ...cookieOptions, maxAge });
}

function isValidSignUpValue(field: keyof authService.NewCustomer, value: string): boolean {
  if (field === 'username') return USERNAME_PATTERN.test(value);
  if (field === 'password') return isValidNewPassword(value);
  return isValidProfileValue(field, value);
}

// Copies only the known fields, so a role or status in the request is never used.
function parseSignUp(body: unknown): authService.NewCustomer | { invalidField: string } {
  const customer = { username: '', password: '', displayName: '', email: '', phone: '' };
  for (const field of Object.keys(customer) as (keyof typeof customer)[]) {
    const raw = requiredText(body, field);
    // Spaces are a real part of a password, so it is kept as typed.
    const value = field === 'password' ? raw : raw?.trim();
    if (!value || !isValidSignUpValue(field, value)) return { invalidField: field };
    customer[field] = value;
  }
  return customer;
}

export async function signUp(req: Request, res: Response): Promise<void> {
  const customer = parseSignUp(req.body);
  if ('invalidField' in customer) {
    res.status(400).json({ error: `Invalid ${customer.invalidField}` });
    return;
  }

  const user = await authService.createCustomer(customer);
  if (!user) {
    res.status(409).json({ error: 'Username is already taken' });
    return;
  }

  await audit(user.id, 'user.created');
  await startSession(req, res, user.id, false);
  res.status(201).json({ data: { user } });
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
  // Optional: missing means "not ticked", but anything other than true/false is a client bug.
  if (fields.remember !== undefined && typeof fields.remember !== 'boolean') {
    res.status(400).json({ error: 'Remember must be true or false' });
    return;
  }
  const remember = fields.remember === true;

  const user = await authService.findUserByLogin(username, password, role);
  if (!user) {
    await audit(null, 'login.failed');
    // VULN: A07 Authentication Failures – the message reveals whether the username exists.
    const usernameExists = await authService.usernameExists(username);
    res.status(401).json({ error: usernameExists ? 'Wrong password' : 'User not found' });
    return;
  }

  await startSession(req, res, user.id, remember);
  await audit(user.id, 'login.succeeded');
  res.json({ data: { user } });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const sessionId = sessionIdFromCookie(req);
  if (sessionId !== null) {
    await authService.deleteSession(sessionId);
  }
  res.clearCookie(SESSION_COOKIE_NAME, cookieOptions);
  await audit(authenticatedUser(req).id, 'logout');
  res.status(204).end();
}

export function me(req: Request, res: Response): void {
  res.json({ data: { user: authenticatedUser(req) } });
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const username = requiredText(req.body, 'username');
  if (username === null) {
    res.status(400).json({ error: 'Username is required' });
    return;
  }

  const userId = await authService.sendResetLink(username);
  if (userId !== null) {
    await audit(userId, 'password.reset_requested');
  }
  // The same answer for every username, so nobody can check which ones exist.
  res.json({ data: { message: 'If the account exists, we sent a reset link' } });
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const newPassword = requiredText(req.body, 'newPassword');
  if (newPassword === null || !isValidNewPassword(newPassword)) {
    res.status(400).json({ error: 'Invalid new password' });
    return;
  }

  const token = requiredText(req.body, 'token');
  const userId = token === null ? null : await authService.resetPassword(token, newPassword);
  if (userId === null) {
    res.status(400).json({ error: 'Reset link is invalid or expired' });
    return;
  }
  await audit(userId, 'password.reset');
  res.status(204).end();
}
