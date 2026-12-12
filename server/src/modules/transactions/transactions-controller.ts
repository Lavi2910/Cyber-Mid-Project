import type { Request, Response } from 'express';
import {
  DEFAULT_TRANSACTION_PAGE,
  MAX_ACCOUNT_ID,
  TRANSACTION_PAGE_SIZE,
} from '../../constants.ts';
import { authenticatedUser } from '../../lib/auth.ts';
import { parsePositiveId } from '../../lib/validate.ts';
import { listTransactions } from './transactions-service.ts';
import type { TransactionFilters } from './transactions-service.ts';

const FILTER_KEYS = ['q', 'from', 'to', 'type', 'page', 'accountId'] as const;
const CALENDAR_DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const MAX_PAGE =
  Math.floor(Number.MAX_SAFE_INTEGER / TRANSACTION_PAGE_SIZE) + DEFAULT_TRANSACTION_PAGE;
const INVALID_FILTERS = 'Invalid transaction filters';

export type TransactionValidationResult =
  { ok: true; filters: TransactionFilters } | { ok: false; error: typeof INVALID_FILTERS };

function parseUtcDay(value: string): Date | undefined {
  // PostgreSQL's calendar has no year zero, unlike JavaScript's ISO dates.
  if (!CALENDAR_DATE.test(value) || value.startsWith('0000-')) {
    return undefined;
  }

  const iso = `${value}T00:00:00.000Z`;
  const date = new Date(iso);
  // Date may silently roll a nonexistent day into the next month.
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== iso) {
    return undefined;
  }
  return date;
}

export function validateTransactionQuery(
  query: URLSearchParams | Readonly<Record<string, unknown>>,
): TransactionValidationResult {
  const names = query instanceof URLSearchParams ? query.keys() : Object.keys(query);
  for (const name of names) {
    if (FILTER_KEYS.some((key) => name.startsWith(`${key}[`))) {
      return { ok: false, error: INVALID_FILTERS };
    }
  }

  const params: Partial<Record<(typeof FILTER_KEYS)[number], string>> = {};
  for (const key of FILTER_KEYS) {
    if (query instanceof URLSearchParams) {
      const values = query.getAll(key);
      if (values.length > 1) return { ok: false, error: INVALID_FILTERS };
      const [value] = values;
      if (value !== undefined) params[key] = value;
    } else if (Object.hasOwn(query, key)) {
      const value = query[key];
      if (typeof value !== 'string') return { ok: false, error: INVALID_FILTERS };
      params[key] = value;
    }
  }

  const q = params.q?.trim();
  // PostgreSQL text cannot store NUL characters.
  if (q?.includes('\0')) return { ok: false, error: INVALID_FILTERS };

  const type = params.type;
  if (type && type !== 'in' && type !== 'out') {
    return { ok: false, error: INVALID_FILTERS };
  }

  const fromInclusive = params.from ? parseUtcDay(params.from) : undefined;
  const toExclusive = params.to ? parseUtcDay(params.to) : undefined;
  if ((params.from && !fromInclusive) || (params.to && !toExclusive)) {
    return { ok: false, error: INVALID_FILTERS };
  }
  if (fromInclusive && toExclusive && fromInclusive > toExclusive) {
    return { ok: false, error: INVALID_FILTERS };
  }
  if (toExclusive) {
    toExclusive.setUTCDate(toExclusive.getUTCDate() + 1);
  }

  // Bound the page before multiplying so the offset cannot lose precision.
  const page = params.page ? parsePositiveId(params.page, MAX_PAGE) : DEFAULT_TRANSACTION_PAGE;
  if (page === null) {
    return { ok: false, error: INVALID_FILTERS };
  }

  const accountId =
    params.accountId === undefined ? undefined : parsePositiveId(params.accountId, MAX_ACCOUNT_ID);
  if (accountId === null) return { ok: false, error: INVALID_FILTERS };

  return {
    ok: true,
    filters: {
      ...(q ? { q } : {}),
      ...(fromInclusive ? { fromInclusive } : {}),
      ...(toExclusive ? { toExclusive } : {}),
      ...(type === 'in' || type === 'out' ? { type } : {}),
      ...(accountId !== undefined ? { accountId } : {}),
      page,
      pageSize: TRANSACTION_PAGE_SIZE,
      offset: (page - DEFAULT_TRANSACTION_PAGE) * TRANSACTION_PAGE_SIZE,
    },
  };
}

export async function list(req: Request, res: Response): Promise<void> {
  const queryStart = req.originalUrl.indexOf('?');
  const params = new URLSearchParams(
    queryStart === -1 ? '' : req.originalUrl.slice(queryStart + 1),
  );
  const result = validateTransactionQuery(params);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }

  const data = await listTransactions(authenticatedUser(req).id, result.filters);
  if (data === null) {
    res.status(404).json({ error: 'Account not found' });
    return;
  }
  res.json({ data });
}
