import { randomBytes } from 'node:crypto';
import { config } from '../../config.ts';
import {
  ACCOUNT_LAST_DIGITS,
  ACCOUNT_NUMBER_DIGITS,
  BANK_CODE,
  MS_PER_DAY,
  MS_PER_HOUR,
  NEW_ACCOUNT_DAILY_LIMIT_CENTS,
  NEW_ACCOUNT_TYPE,
  PASSWORD_BCRYPT_COST,
  SESSION_ID_BYTES,
} from '../../constants.ts';
import type { AuthUser } from '../../lib/auth.ts';
import { db, inTransaction } from '../../lib/db.ts';

export type NewCustomer = {
  username: string;
  password: string;
  displayName: string;
  email: string;
  phone: string;
};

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

// Creates the user and their first account together. Returns null when the username is taken.
export async function createCustomer(customer: NewCustomer): Promise<AuthUser | null> {
  return inTransaction(async (client) => {
    // ON CONFLICT also covers two people signing up with the same username at the same time.
    const {
      rows: [user],
    } = await client.query<AuthUser>(
      `INSERT INTO users (username, password_hash, display_name, email, phone, role, status)
       VALUES ($1, crypt($2, gen_salt('bf', $3)), $4, $5, $6, 'customer', 'active')
       ON CONFLICT (username) DO NOTHING
       RETURNING ${USER_COLUMNS}`,
      [
        customer.username,
        customer.password,
        PASSWORD_BCRYPT_COST,
        customer.displayName,
        customer.email,
        customer.phone,
      ],
    );
    if (!user) return null;

    // The account number is the bank code plus the user id, like the seed customers.
    const digits = String(user.id).padStart(ACCOUNT_NUMBER_DIGITS, '0');
    await client.query(
      `INSERT INTO accounts
         (user_id, type, account_number, number_last4, balance_cents, daily_limit_cents)
       VALUES ($1, $2, $3, $4, 0, $5)`,
      [
        user.id,
        NEW_ACCOUNT_TYPE,
        `${BANK_CODE}-${digits}`,
        digits.slice(-ACCOUNT_LAST_DIGITS),
        NEW_ACCOUNT_DAILY_LIMIT_CENTS,
      ],
    );
    return user;
  });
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
