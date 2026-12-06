import { randomBytes } from 'node:crypto';
import { config } from '../../config.ts';
import { MS_PER_DAY, MS_PER_HOUR, SESSION_ID_BYTES } from '../../constants.ts';
import type { AuthUser } from '../../lib/auth.ts';
import { db } from '../../lib/db.ts';

const USER_COLUMNS = 'users.id, users.username, users.display_name AS "displayName", users.role';

// One query checks everything, so every failure looks the same to the caller.
// crypt() hashes the typed password with the salt stored in password_hash and compares.
export async function findUserByLogin(
  username: string,
  password: string,
  role: AuthUser['role'],
): Promise<AuthUser | null> {
  const result = await db.query<AuthUser>(
    `SELECT ${USER_COLUMNS}
     FROM users
     WHERE username = $1
       AND password_hash = crypt($2, password_hash)
       AND role = $3
       AND status = 'active'`,
    [username, password, role],
  );
  return result.rows[0] ?? null;
}

export async function findUserById(id: number): Promise<AuthUser | null> {
  const result = await db.query<AuthUser>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [id]);
  return result.rows[0] ?? null;
}

// How long a new session lasts, in milliseconds.
export function sessionLifetimeMs(remember: boolean): number {
  return remember ? config.rememberMeDays * MS_PER_DAY : config.sessionTtlHours * MS_PER_HOUR;
}

// Returns the new session id, which becomes the sid cookie value.
export async function createSession(userId: number, remember: boolean): Promise<string> {
  const sessionId = randomBytes(SESSION_ID_BYTES).toString('hex');
  const expiresAt = new Date(Date.now() + sessionLifetimeMs(remember));
  await db.query('INSERT INTO sessions (id, user_id, expires_at) VALUES ($1, $2, $3)', [
    sessionId,
    userId,
    expiresAt,
  ]);
  return sessionId;
}

// Expired sessions and locked users are ignored here, so they stop working right away.
export async function findUserBySession(sessionId: string): Promise<AuthUser | null> {
  const result = await db.query<AuthUser>(
    `SELECT ${USER_COLUMNS}
     FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.id = $1
       AND sessions.expires_at > now()
       AND users.status = 'active'`,
    [sessionId],
  );
  return result.rows[0] ?? null;
}

export async function deleteSession(sessionId: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE id = $1', [sessionId]);
}
