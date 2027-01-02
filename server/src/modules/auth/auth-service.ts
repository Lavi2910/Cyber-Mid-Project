import { createHash, randomBytes } from 'node:crypto';
import { config } from '../../config.ts';
import {
  ACCOUNT_LAST_DIGITS,
  ACCOUNT_NUMBER_DIGITS,
  BANK_CODE,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  NEW_ACCOUNT_DAILY_LIMIT_CENTS,
  NEW_ACCOUNT_TYPE,
  PASSWORD_BCRYPT_COST,
  RESET_PASSWORD_PATH,
  RESET_TOKEN_BYTES,
  RESET_TOKEN_TTL_MINUTES,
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

// Only used by the planted login bug (vulnerabilities/login-username-enumeration.md).
export async function usernameExists(username: string): Promise<boolean> {
  const { rowCount } = await db.query('SELECT 1 FROM users WHERE username = $1', [username]);
  return rowCount === 1;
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

function hashResetToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Creates a reset link for an active customer and "sends" it. Returns the user id,
// or null when this username cannot reset its password.
export async function sendResetLink(username: string): Promise<number | null> {
  const token = randomBytes(RESET_TOKEN_BYTES).toString('hex');
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * MS_PER_MINUTE);

  const userId = await inTransaction(async (client) => {
    // The row lock makes two requests at once wait in line, so only the newest link works.
    const { rows } = await client.query<{ id: number }>(
      `SELECT id FROM users
       WHERE username = $1 AND role = 'customer' AND status = 'active'
       FOR UPDATE`,
      [username],
    );
    if (rows.length === 0) return null;

    await client.query('DELETE FROM password_resets WHERE user_id = $1', [rows[0].id]);
    await client.query(
      'INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
      [hashResetToken(token), rows[0].id, expiresAt],
    );
    return rows[0].id;
  });
  if (userId === null) return null;

  // The app has no email, so the server log plays the customer's inbox (specs/forgot-password.md).
  console.log(`Password reset link: ${config.clientOrigin}${RESET_PASSWORD_PATH}?token=${token}`);
  return userId;
}

// Uses up the token, changes the password and logs the user out everywhere.
// Returns the user id, or null when the token does not work.
export async function resetPassword(token: string, newPassword: string): Promise<number | null> {
  return inTransaction(async (client) => {
    const tokenHash = hashResetToken(token);

    // Lock the user before the token, like sendResetLink, so the two cannot deadlock.
    const { rows } = await client.query<{ id: number }>(
      `SELECT users.id
       FROM users
       JOIN password_resets ON password_resets.user_id = users.id
       WHERE password_resets.token_hash = $1
       FOR UPDATE OF users`,
      [tokenHash],
    );
    if (rows.length === 0) return null;
    const userId = rows[0].id;

    // Deleting the token is also the check, so two requests at once cannot both use it.
    const deleted = await client.query(
      'DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > now()',
      [tokenHash],
    );
    if (deleted.rowCount !== 1) return null;

    const { rowCount } = await client.query(
      `UPDATE users
       SET password_hash = crypt($2, gen_salt('bf', $3))
       WHERE id = $1 AND role = 'customer' AND status = 'active'`,
      [userId, newPassword, PASSWORD_BCRYPT_COST],
    );
    if (rowCount !== 1) return null;

    await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    return userId;
  });
}
