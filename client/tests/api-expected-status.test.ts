import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API } from '../src/constants.ts';
import { api, apiBlob, ApiError } from '../src/lib/api.ts';
import { classifyPasswordChangeError } from '../src/pages/Profile/password-change.ts';

const body = { currentPassword: 'sample-old', newPassword: 'sample-new' };

function changePassword() {
  return api<void>(API.profilePassword, {
    method: 'POST',
    body,
    expectedStatus: 204,
    rejectRedirects: true,
  });
}

function hasApiError(status: number, message: string) {
  return (error: unknown) =>
    error instanceof ApiError && error.status === status && error.message === message;
}

test('accepts an exact 204 without reading a body and sends the credentialed JSON POST', async (t) => {
  const response = new Response(null, { status: 204 });
  const readJson = t.mock.method(response, 'json');
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => response);

  assert.equal(await changePassword(), undefined);
  assert.equal(readJson.mock.callCount(), 0);
  assert.deepEqual(fetchMock.mock.calls[0].arguments, [
    '/api/profile/password',
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      redirect: 'error',
    },
  ]);
});

for (const { label, status, content } of [
  { label: '200 with valid JSON', status: 200, content: '{"data":true}' },
  { label: '200 with no body', status: 200, content: null },
  { label: '200 with malformed JSON', status: 200, content: '<html>Unexpected result</html>' },
  { label: '201 Created', status: 201, content: null },
  { label: '202 Accepted', status: 202, content: null },
  { label: '205 Reset Content', status: 205, content: null },
]) {
  test(`rejects ${label} without reading or exposing the response body`, async (t) => {
    const response = new Response(content, { status });
    const readJson = t.mock.method(response, 'json');
    t.mock.method(globalThis, 'fetch', async () => response);
    await assert.rejects(
      changePassword(),
      hasApiError(status, 'Unexpected response from the server'),
    );
    assert.equal(readJson.mock.callCount(), 0);
  });
}

for (const [status, message] of [
  [400, 'Invalid password change'],
  [400, 'Invalid JSON'],
  [401, 'Current password is incorrect'],
  [401, 'Not logged in'],
] as const) {
  test(`preserves HTTP ${status}: ${message}`, async (t) => {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ error: message }, { status }),
    );
    await assert.rejects(changePassword(), hasApiError(status, message));
    assert.equal(fetchMock.mock.callCount(), 1);
  });
}

test('classifies a malformed HTTP 401 response as unconfirmed', async (t) => {
  for (const content of ['<html>Login</html>', '{"error":401}', 'null']) {
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
      return new Response(content, { status: 401 });
    });
    await assert.rejects(changePassword(), (error: unknown) => {
      assert.ok(hasApiError(401, 'Something went wrong')(error));
      assert.equal(classifyPasswordChangeError(error), 'unconfirmed');
      return true;
    });
    fetchMock.mock.restore();
  }
});

test('instructs Fetch to reject redirects and does not retry a rejected redirect', async (t) => {
  const fetchMock = t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, options: RequestInit) => {
      if (options.redirect === 'error') throw new TypeError('Redirect rejected');
      return new Response(null, { status: 204 });
    },
  );
  await assert.rejects(changePassword(), hasApiError(0, 'Cannot reach the server'));
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('wraps a network failure without automatically retrying', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('Network failure');
  });
  await assert.rejects(changePassword(), hasApiError(0, 'Cannot reach the server'));
  assert.equal(fetchMock.mock.callCount(), 1);
});

test('the opt-in mode does not change ordinary JSON or PDF requests', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    return new Response(null, { status: 204 });
  });
  await changePassword();

  fetchMock.mock.mockImplementation(async () => Response.json({ data: { username: 'fixture' } }));
  assert.deepEqual(await api(API.profile), { username: 'fixture' });
  fetchMock.mock.mockImplementation(async () => new Response('<html>Unexpected result</html>'));
  assert.equal(await api(API.profile), undefined);

  fetchMock.mock.mockImplementation(async () => {
    return new Response('%PDF-fixture', { headers: { 'Content-Type': 'application/pdf' } });
  });
  assert.equal(await (await apiBlob(API.statementDownload(42))).text(), '%PDF-fixture');
  for (const call of fetchMock.mock.calls.slice(1)) {
    const [, options] = call.arguments;
    assert.equal(options.redirect, undefined);
    assert.equal(options.credentials, 'include');
  }
});
