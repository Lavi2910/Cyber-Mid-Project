// The one way the client talks to the server. Sends the session cookie, sends and
// reads JSON or downloads a PDF, and throws ApiError on request errors.

const API_URL = import.meta.env?.VITE_API_URL ?? '';
const PDF_MEDIA_TYPE = 'application/pdf';
const PDF_SIGNATURE = '%PDF-';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  // Optional: the one success status this call accepts. Any other 2xx then throws
  // ApiError, for actions that must be confirmed exactly (logout needs 204).
  expectedStatus?: number;
  rejectRedirects?: boolean;
};

async function request(path: string, options: ApiOptions = {}): Promise<Response> {
  try {
    return await fetch(`${API_URL}/api${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      // A method-preserving redirect must not replay a credential-bearing body.
      ...(options.rejectRedirects ? { redirect: 'error' } : {}),
    });
  } catch {
    throw new ApiError('Cannot reach the server', 0);
  }
}

async function responseError(response: Response): Promise<ApiError> {
  const json: unknown = await response.json().catch(() => null);
  const message =
    json && typeof json === 'object' && 'error' in json && typeof json.error === 'string'
      ? json.error
      : 'Something went wrong';
  return new ApiError(message, response.status);
}

// Usage: const { user } = await api<{ user: User }>(API.me);
export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const response = await request(path, options);
  const { expectedStatus } = options;
  if (expectedStatus !== undefined && response.ok && response.status !== expectedStatus) {
    throw new ApiError('Unexpected response from the server', response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  if (!response.ok) throw await responseError(response);

  const json: { data?: T } | null = await response.json().catch(() => null);
  return json?.data as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  const response = await request(path);
  if (!response.ok) throw await responseError(response);

  const invalidPdf = new ApiError('Invalid PDF response', response.status);
  if (response.status !== 200) throw invalidPdf;
  const mediaType = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (mediaType !== PDF_MEDIA_TYPE) throw invalidPdf;

  const blob = await response.blob().catch(() => {
    throw new ApiError('Could not read the PDF response', response.status);
  });
  // A proxy or upstream error page can carry an incorrect PDF header.
  if (
    blob.size <= PDF_SIGNATURE.length ||
    (await blob.slice(0, PDF_SIGNATURE.length).text()) !== PDF_SIGNATURE
  ) {
    throw invalidPdf;
  }
  return blob;
}
