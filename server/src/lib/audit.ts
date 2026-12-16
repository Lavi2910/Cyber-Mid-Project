import { db } from './db.ts';

export async function audit(actorId: number | null, event: string): Promise<void> {
  try {
    await db.query('INSERT INTO audit_log (actor_id, event) VALUES ($1, $2)', [actorId, event]);
  } catch (error) {
    // Audit persistence is best-effort and must not change the audited action's result.
    console.error('Could not save audit event', error);
  }
  try {
    // Keep one structured server log entry as a fallback when persistence is unavailable.
    console.info('[audit]', { actorId, event });
  } catch {
    // Logging failures are isolated for the same reason as database failures.
  }
}
