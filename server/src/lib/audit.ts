export async function audit(actorId: number | null, event: string): Promise<void> {
  try {
    // CMP-23 replaces this sink with the persistent audit log.
    console.info('[audit]', { actorId, event });
  } catch {
    // An unavailable audit sink must not fail the action that was audited.
  }
}
