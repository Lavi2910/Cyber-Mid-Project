import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API } from '../src/constants.ts';
import { api, apiBlob, ApiError } from '../src/lib/api.ts';

const path = API.statementDownload(42);
const pdfBytes = Uint8Array.of(37, 80, 68, 70, 45, 49, 46, 55, 10, 255, 0);
const pdfHeaders = { 'Content-Type': 'application/pdf' };

function hasApiError(status: number, message: string) {
  return (error: unknown) =>
    error instanceof ApiError && error.status === status && error.message === message;
}

test('downloads PDF bytes with GET and included credentials', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    return new Response(pdfBytes, { headers: { 'Content-Type': 'Application/PDF; version=1.7' } });
  });
  const blob = await apiBlob(path);
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, '/api/statements/42/download');
  assert.equal(options.method, 'GET');
  assert.equal(options.credentials, 'include');
  assert.equal(options.body, undefined);
  assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), pdfBytes);
});

test('rejects a successful response with missing or incorrect media type', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response(pdfBytes));
  await assert.rejects(apiBlob(path), hasApiError(200, 'Invalid PDF response'));
  fetchMock.mock.mockImplementation(async () => new Response('<html>Login</html>'));
  await assert.rejects(apiBlob(path), hasApiError(200, 'Invalid PDF response'));
});

test('rejects a partial PDF even when it starts with the PDF signature', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response(pdfBytes, {
      status: 206,
      headers: { ...pdfHeaders, 'Content-Range': 'bytes 0-10/100' },
    });
  });
  await assert.rejects(apiBlob(path), hasApiError(206, 'Invalid PDF response'));
});

test('rejects an empty PDF body', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { headers: pdfHeaders }));
  await assert.rejects(apiBlob(path), hasApiError(200, 'Invalid PDF response'));
});

test('rejects HTML mislabeled as a PDF', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response('<html>Login</html>', { headers: pdfHeaders });
  });
  await assert.rejects(apiBlob(path), hasApiError(200, 'Invalid PDF response'));
});

test('wraps an unreadable PDF body in ApiError', async (t) => {
  const response = new Response(pdfBytes, { headers: pdfHeaders });
  await response.arrayBuffer();
  t.mock.method(globalThis, 'fetch', async () => response);
  await assert.rejects(apiBlob(path), hasApiError(200, 'Could not read the PDF response'));
});

test('wraps a network failure in ApiError', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(apiBlob(path), hasApiError(0, 'Cannot reach the server'));
});

for (const [status, message] of [
  [401, 'Not logged in'],
  [404, 'Statement not found'],
] as const) {
  test(`preserves the HTTP ${status} status and JSON error`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ error: message }, { status }));
    await assert.rejects(apiBlob(path), hasApiError(status, message));
  });
}

test('rejects a 500 even when it contains PDF bytes', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => {
    return new Response(pdfBytes, { status: 500, headers: pdfHeaders });
  });
  await assert.rejects(apiBlob(path), hasApiError(500, 'Something went wrong'));
});

test('the JSON helper still unwraps data and accepts a 204', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [] }));
  assert.deepEqual(await api(API.statements), []);
  fetchMock.mock.mockImplementation(async () => new Response(null, { status: 204 }));
  assert.equal(await api(API.statements), undefined);
});

test('both helpers preserve HTTP 401 when the error body is malformed', async (t) => {
  for (const body of ['null', '{"error":42}', '<html>Login</html>']) {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
      return new Response(body, { status: 401 });
    });
    await assert.rejects(api(API.statements), hasApiError(401, 'Something went wrong'));
    await assert.rejects(apiBlob(path), hasApiError(401, 'Something went wrong'));
    fetchMock.mock.restore();
  }
});

test('logout requires exactly 204 and preserves HTTP and network failures', async (t) => {
  const logout = () => api(API.logout, { method: 'POST', expectedStatus: 204 });
  const fetchMock = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(null, { status: 204 }),
  );
  assert.equal(await logout(), undefined);
  const [url, options] = fetchMock.mock.calls[0].arguments;
  assert.equal(url, '/api/auth/logout');
  assert.equal(options.method, 'POST');
  assert.equal(options.credentials, 'include');
  for (const status of [200, 202]) {
    fetchMock.mock.mockImplementation(async () => Response.json({ data: 'ok' }, { status }));
    await assert.rejects(logout(), hasApiError(status, 'Unexpected response from the server'));
    assert.equal(await api(API.logout), 'ok');
  }
  fetchMock.mock.mockImplementation(async () =>
    Response.json({ error: 'Not logged in' }, { status: 401 }),
  );
  await assert.rejects(logout(), hasApiError(401, 'Not logged in'));
  fetchMock.mock.mockImplementation(async () => {
    throw new TypeError('Failed to fetch');
  });
  await assert.rejects(logout(), hasApiError(0, 'Cannot reach the server'));
});
