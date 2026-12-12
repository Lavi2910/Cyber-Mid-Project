import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isValidElement } from 'react';
import { matchRoutes, type RouteObject } from 'react-router';
import { createServer } from 'vite';
import { ROUTES } from '../src/constants.ts';
import {
  classifyAdminResourceError,
  parseCustomers,
} from '../src/pages/Admin/admin-customers-data.ts';

const validCustomer = {
  id: 100245,
  displayName: 'Dana Katz',
  username: 'dana.k',
  role: 'customer',
  status: 'active',
  balanceCents: 12345,
} as const;

test('accepts valid customers and safe-integer balance extremes', () => {
  const value = [
    { ...validCustomer, balanceCents: Number.MAX_SAFE_INTEGER },
    { ...validCustomer, id: 100246, status: 'locked', balanceCents: Number.MIN_SAFE_INTEGER },
  ];
  assert.deepEqual(parseCustomers(value), value);
});

test('rejects a successful response that is not a customer array', () => {
  for (const value of [undefined, null, {}, { data: [] }, 'customers']) {
    assert.throws(() => parseCustomers(value), /invalid customer list/);
  }
});

test('rejects malformed customer fields before rendering', () => {
  for (const customer of [
    { ...validCustomer, id: 0 },
    { ...validCustomer, id: 1.5 },
    { ...validCustomer, displayName: null },
    { ...validCustomer, username: 42 },
    { ...validCustomer, role: 'admin' },
    { ...validCustomer, status: 'disabled' },
    { ...validCustomer, balanceCents: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.throws(() => parseCustomers([customer]), /invalid customer list/);
  }
});

test('classifies authorization failures separately from retryable errors', () => {
  assert.deepEqual(classifyAdminResourceError({ status: 401 }), {
    type: 'redirect',
    path: ROUTES.adminLogin,
  });
  assert.deepEqual(classifyAdminResourceError({ status: 403 }), {
    type: 'redirect',
    path: ROUTES.home,
  });
  assert.deepEqual(classifyAdminResourceError({ status: 500 }), { type: 'show-error' });
  assert.deepEqual(classifyAdminResourceError(new Error('network')), { type: 'show-error' });
});

test('the admin route uses the separate admin login portal', async () => {
  const vite = await createServer({
    root: fileURLToPath(new URL('..', import.meta.url)),
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true },
  });
  try {
    const module = (await vite.ssrLoadModule('/src/app-routes.tsx')) as {
      appRoutes: RouteObject[];
    };
    const matches = matchRoutes(module.appRoutes, ROUTES.admin);
    assert.ok(matches, 'The /admin route must exist');
    const authMatch = matches.find(({ route }) => {
      if (!isValidElement<{ loginPath?: string }>(route.element)) return false;
      return route.element.props.loginPath !== undefined;
    });
    assert.ok(authMatch, 'The /admin route must have its own authentication guard');
    assert.ok(isValidElement<{ loginPath?: string }>(authMatch.route.element));
    assert.equal(authMatch.route.element.props.loginPath, ROUTES.adminLogin);
  } finally {
    await vite.close();
  }
});
