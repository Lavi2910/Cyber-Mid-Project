import { SUPPORT_REQUEST_TIMEOUT_MS } from '../../constants.ts';
import { api, ApiError, type ApiOptions } from '../../lib/api.ts';
import type { Ticket, TicketDetails, TicketMessage, TicketSummary } from './support-types.ts';

function isRecord(data: unknown): data is Record<string, unknown> {
  return typeof data === 'object' && data !== null;
}

function isId(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isTimestamp(value: unknown): boolean {
  return value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)));
}

export function isTicket(data: unknown): data is Ticket {
  return (
    isRecord(data) &&
    isId(data.id) &&
    typeof data.subject === 'string' &&
    (data.status === 'open' || data.status === 'closed')
  );
}

function isTicketSummary(data: unknown): data is TicketSummary {
  return isRecord(data) && isTimestamp(data.updatedAt) && isTicket(data);
}

export function isTicketList(data: unknown): data is TicketSummary[] {
  return Array.isArray(data) && data.every(isTicketSummary);
}

export function isTicketMessage(data: unknown): data is TicketMessage {
  return (
    isRecord(data) &&
    isId(data.id) &&
    typeof data.authorName === 'string' &&
    typeof data.isStaff === 'boolean' &&
    typeof data.body === 'string' &&
    isTimestamp(data.createdAt)
  );
}

export function isTicketDetails(data: unknown): data is TicketDetails {
  return (
    isRecord(data) &&
    Array.isArray(data.messages) &&
    data.messages.every(isTicketMessage) &&
    isTicket(data)
  );
}

export async function supportRequest<T>(
  path: string,
  validate: (data: unknown) => data is T,
  options: Omit<ApiOptions, 'signal'> = {},
): Promise<T> {
  const signal = AbortSignal.timeout(SUPPORT_REQUEST_TIMEOUT_MS);
  try {
    const data = await api<unknown>(path, { ...options, signal });
    if (!validate(data)) throw new Error('Could not read the server response');
    return data;
  } catch (error: unknown) {
    if (error instanceof ApiError && error.status === 401) throw error;
    if (signal.aborted) throw new ApiError('The request timed out. Try again.', 0);
    throw error;
  }
}
