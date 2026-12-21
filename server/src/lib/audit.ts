import { db } from './db.ts';

export async function audit(actorId: number | null, event: string): Promise<void> {
  try {
    await db.query('INSERT INTO audit_log (actor_id, event) VALUES ($1, $2)', [actorId, event]);
  } catch (error) {
    // Audit persistence is best-effort and must not change the audited action's result.
    try {
      console.error('Could not save audit event', error);
    } catch {
      // A broken fallback logger must not leak the persistence failure either.
    }
  }
}
