export type AuditEntry = {
  id: number;
  actorUsername: string | null;
  event: string;
  createdAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAuditEntry(value: unknown): value is AuditEntry {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.id) &&
    Number(value.id) > 0 &&
    (typeof value.actorUsername === 'string' || value.actorUsername === null) &&
    typeof value.event === 'string' &&
    typeof value.createdAt === 'string' &&
    Number.isFinite(Date.parse(value.createdAt))
  );
}

export function parseAuditEntries(value: unknown): AuditEntry[] {
  if (!Array.isArray(value) || !value.every(isAuditEntry)) {
    throw new Error('The server returned an invalid audit log.');
  }
  return value;
}
