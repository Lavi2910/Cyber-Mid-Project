// Applies db/migrations/*.sql, then db/seeds/*.sql, in name order.
// Each file runs once: applied files are recorded in schema_migrations.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../lib/db.ts';
import { requireEnv } from '../lib/env.ts';

const DB_DIR = path.resolve(import.meta.dirname, '../../../db');
const FOLDERS = ['migrations', 'seeds'];

const seedPassword = requireEnv('SEED_USER_PASSWORD');

async function listSqlFiles(folder: string): Promise<string[]> {
  const names = await readdir(path.join(DB_DIR, folder));
  return names
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => `${folder}/${name}`);
}

async function appliedFiles(): Promise<Set<string>> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const result = await db.query<{ filename: string }>('SELECT filename FROM schema_migrations');
  return new Set(result.rows.map((row) => row.filename));
}

// The file and its schema_migrations row commit together, or not at all.
async function applyFile(file: string): Promise<void> {
  const sql = await readFile(path.join(DB_DIR, file), 'utf8');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Seeds read it with current_setting('app.seed_user_password'); it ends with the transaction.
    await client.query("SELECT set_config('app.seed_user_password', $1, true)", [seedPassword]);
    await client.query(sql);
    await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw new Error(`Failed to apply ${file}`, { cause: err });
  } finally {
    client.release();
  }
}

async function migrate(): Promise<void> {
  const applied = await appliedFiles();
  for (const folder of FOLDERS) {
    for (const file of await listSqlFiles(folder)) {
      if (applied.has(file)) continue;
      await applyFile(file);
      console.log(`Applied ${file}`);
    }
  }
  console.log('Database is up to date');
}

try {
  await migrate();
} finally {
  await db.end();
}
