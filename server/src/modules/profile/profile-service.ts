import { PASSWORD_BCRYPT_COST } from '../../constants.ts';
import { audit } from '../../lib/audit.ts';
import { db } from '../../lib/db.ts';

type Profile = {
  username: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  address: string | null;
};

export type ProfileUpdate = Partial<Omit<Profile, 'username'>>;

const PUBLIC_COLUMNS = 'username, display_name AS "displayName", email, phone, address';
const MUTABLE_COLUMNS = [
  ['displayName', 'display_name'],
  ['email', 'email'],
  ['phone', 'phone'],
  ['address', 'address'],
] as const;

export async function getProfile(actorId: number): Promise<Profile | null> {
  const { rows } = await db.query<Profile>(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [
    actorId,
  ]);
  return rows[0] ?? null;
}

export async function updateProfile(
  actorId: number,
  update: ProfileUpdate,
): Promise<Profile | null> {
  const values: (number | string | null)[] = [actorId];
  const assignments: string[] = [];
  // Assign only supplied fields so a concurrent write to a different field survives.
  for (const [field, column] of MUTABLE_COLUMNS) {
    const value = update[field];
    if (value === undefined) continue;
    values.push(value);
    assignments.push(`${column} = $${values.length}`);
  }

  const {
    rows: [profile],
  } = await db.query<Profile>(
    `UPDATE users SET ${assignments.join(', ')} WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    values,
  );
  if (!profile) return null;

  await audit(actorId, 'user.updated');
  return profile;
}

export async function updatePassword(
  actorId: number,
  currentPassword: string,
  newPassword: string,
): Promise<boolean> {
  // PostgreSQL rechecks the password predicate after waiting for a concurrent update.
  const { rowCount } = await db.query(
    `UPDATE users
     SET password_hash = crypt($3, gen_salt('bf', $4))
     WHERE id = $1 AND password_hash = crypt($2, password_hash)`,
    [actorId, currentPassword, newPassword, PASSWORD_BCRYPT_COST],
  );
  if (rowCount !== 1) return false;

  await audit(actorId, 'password.changed');
  return true;
}
