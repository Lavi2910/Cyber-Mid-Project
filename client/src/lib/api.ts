// The one way the client talks to the server. Sends the session cookie, sends and
// reads JSON, returns the response's `data`, and throws ApiError on any error.

const API_URL = import.meta.env.VITE_API_URL;

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
};

// Usage: const { user } = await api<{ user: User }>(API.me);
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch {
    throw new ApiError('Cannot reach the server', 0);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const json: { data?: T; error?: string } | null = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(json?.error ?? 'Something went wrong', response.status);
  }
  if (json?.data == null) {
    throw new ApiError('Could not read the server response', response.status);
  }
  return json.data;
}
