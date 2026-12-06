const pendingInMemory = new Map<string, string>();

function readPending(key: string) {
  const inMemory = pendingInMemory.get(key);
  if (inMemory) return inMemory;
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePending(key: string, value: string | null) {
  if (value === null) pendingInMemory.delete(key);
  else pendingInMemory.set(key, value);

  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Storage can be blocked by the browser. Keep retries working within this page.
  }
}

export async function pendingSubmission(userId: number, path: string, fields: readonly string[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(fields));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const fingerprint = Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
  const key = `support:pending:${userId}:${path}:${fingerprint}`;
  const requestId = readPending(key) ?? crypto.randomUUID();
  savePending(key, requestId);

  return {
    requestId,
    complete() {
      if (readPending(key) === requestId) savePending(key, null);
    },
  };
}
