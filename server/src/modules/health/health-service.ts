import { db } from '../../lib/db.ts';

// Throws if the database cannot be reached, so the error handler answers 500.
export async function checkDatabase(): Promise<void> {
  await db.query('SELECT 1');
}
