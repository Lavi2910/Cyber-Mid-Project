import pg from 'pg';
import { requireEnv } from './env.ts';

// One shared connection pool. Always pass user input as $1, $2... parameters.
export const db = new pg.Pool({ connectionString: requireEnv('DATABASE_URL') });
