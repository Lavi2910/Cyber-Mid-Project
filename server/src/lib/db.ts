import pg from 'pg';
import type { PoolClient } from 'pg';
import { requireEnv } from './env.ts';

// One shared connection pool. Always pass user input as $1, $2... parameters.
export const db = new pg.Pool({ connectionString: requireEnv('DATABASE_URL') });

// Runs `work` on one connection between BEGIN and COMMIT. Any error rolls everything back,
// so the database never keeps half of the work.
export async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let isBroken = false;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // A connection that cannot even roll back is closed instead of reused.
      isBroken = true;
    }
    throw error;
  } finally {
    client.release(isBroken);
  }
}
