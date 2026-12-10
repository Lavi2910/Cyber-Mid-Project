import type { NextFunction, Request, Response } from 'express';
import { SESSION_COOKIE_NAME } from '../constants.ts';
import { findUserBySession } from '../modules/auth/auth-service.ts';

export type AuthUser = {
  id: number;
  username: string;
  displayName: string;
  role: 'customer' | 'admin';
};

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function sessionIdFromCookie(req: Request): string | null {
  const value: unknown = req.cookies?.[SESSION_COOKIE_NAME];
  return typeof value === 'string' && value !== '' ? value : null;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const sessionId = sessionIdFromCookie(req);
  const user = sessionId === null ? null : await findUserBySession(sessionId);
  if (!user) {
    res.status(401).json({ error: 'Not logged in' });
    return;
  }
  req.user = user;
  next();
}

// Controllers use this after requireAuth has populated the request.
export function authenticatedUser(req: Request): AuthUser {
  if (!req.user) throw new Error('Authenticated handler is missing a user');
  return req.user;
}

// Runs after requireAuth.
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Admins only' });
    return;
  }
  next();
}
