export function parsePositiveId(value: string, maxId = Number.MAX_SAFE_INTEGER): number | null {
  if (!/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 && id <= maxId ? id : null;
}

export function requiredText(input: unknown, key: string): string | null {
  if (typeof input !== 'object' || input === null || !Object.hasOwn(input, key)) return null;
  const value = (input as Record<string, unknown>)[key];
  return typeof value === 'string' && value.trim() && !value.includes('\0') ? value : null;
}
