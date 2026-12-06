import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.ts';
import { db } from './db.ts';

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

async function findUserById(id: number): Promise<AuthUser | null> {
  const result = await db.query<AuthUser>(
    'SELECT id, username, display_name AS "displayName", role FROM users WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

// Day 0 stub: acts as the DEV_USER_ID user. The real version (auth-login spec)
// reads the sid cookie first; the signature stays the same.
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const user = config.devUserId === null ? null : await findUserById(config.devUserId);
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
