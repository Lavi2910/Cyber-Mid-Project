import { ROUTES } from '../../constants.ts';

export type AdminTicketSummary = {
  id: number;
  subject: string;
  status: 'open' | 'closed';
  customerName: string;
  updatedAt: string;
};

export type TicketMessage = {
  id: number;
  authorName: string;
  isStaff: boolean;
  body: string;
  createdAt: string;
};

export type TicketDetails = {
  id: number;
  subject: string;
  status: 'open' | 'closed';
  messages: TicketMessage[];
};

type ResourceErrorAction = { type: 'redirect'; path: string } | { type: 'show-error' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStatus(value: unknown): value is 'open' | 'closed' {
  return value === 'open' || value === 'closed';
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

function isPositiveId(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function isMessage(value: unknown): value is TicketMessage {
  return (
    isRecord(value) &&
    isPositiveId(value.id) &&
    typeof value.authorName === 'string' &&
    typeof value.isStaff === 'boolean' &&
    typeof value.body === 'string' &&
    isDate(value.createdAt)
  );
}

export function parseAdminTickets(value: unknown): AdminTicketSummary[] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (ticket) =>
        isRecord(ticket) &&
        isPositiveId(ticket.id) &&
        typeof ticket.subject === 'string' &&
        isStatus(ticket.status) &&
        typeof ticket.customerName === 'string' &&
        isDate(ticket.updatedAt),
    )
  ) {
    throw new Error('The server returned an invalid ticket list.');
  }
  return value;
}

export function parseTicketDetails(value: unknown): TicketDetails {
  if (
    !isRecord(value) ||
    !isPositiveId(value.id) ||
    typeof value.subject !== 'string' ||
    !isStatus(value.status) ||
    !Array.isArray(value.messages) ||
    !value.messages.every(isMessage)
  ) {
    throw new Error('The server returned an invalid conversation.');
  }
  return value as TicketDetails;
}

export function parseTicketMessage(value: unknown): TicketMessage {
  if (!isMessage(value)) throw new Error('The server returned an invalid message.');
  return value;
}

export function classifyAdminSupportError(error: unknown): ResourceErrorAction {
  if (!isRecord(error)) return { type: 'show-error' };
  if (error.status === 401) return { type: 'redirect', path: ROUTES.adminLogin };
  if (error.status === 403) return { type: 'redirect', path: ROUTES.home };
  return { type: 'show-error' };
}
