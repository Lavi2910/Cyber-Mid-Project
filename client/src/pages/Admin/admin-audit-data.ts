export type AuditEntry = {
  id: number;
  actorUsername: string | null;
  event: string;
  createdAt: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function isAuditEntry(value: unknown): value is AuditEntry {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.id) &&
    Number(value.id) > 0 &&
    (typeof value.actorUsername === 'string' || value.actorUsername === null) &&
    typeof value.event === 'string' &&
    isIsoTimestamp(value.createdAt)
  );
}

export function parseAuditEntries(value: unknown): AuditEntry[] {
  if (!Array.isArray(value) || !value.every(isAuditEntry)) {
    throw new Error('The server returned an invalid audit log.');
  }
  return value;
}
