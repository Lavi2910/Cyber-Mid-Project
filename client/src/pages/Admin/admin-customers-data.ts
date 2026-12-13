import { ROUTES } from '../../constants.ts';

export type Customer = {
  id: number;
  displayName: string;
  username: string;
  role: 'customer';
  status: 'active' | 'locked';
  balanceCents: number;
};

type AdminResourceErrorAction = { type: 'redirect'; path: string } | { type: 'show-error' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCustomer(value: unknown): value is Customer {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.id) &&
    Number(value.id) > 0 &&
    typeof value.displayName === 'string' &&
    typeof value.username === 'string' &&
    value.role === 'customer' &&
    (value.status === 'active' || value.status === 'locked') &&
    Number.isSafeInteger(value.balanceCents)
  );
}

export function parseCustomers(value: unknown): Customer[] {
  // API payloads are untyped at runtime; validate them before the UI relies on their shape.
  if (!Array.isArray(value) || !value.every(isCustomer)) {
    throw new Error('The server returned an invalid customer list.');
  }
  return value;
}

export function classifyAdminResourceError(error: unknown): AdminResourceErrorAction {
  if (!isRecord(error)) return { type: 'show-error' };
  if (error.status === 401) return { type: 'redirect', path: ROUTES.adminLogin };
  if (error.status === 403) return { type: 'redirect', path: ROUTES.home };
  return { type: 'show-error' };
}
