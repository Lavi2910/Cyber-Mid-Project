export type TicketStatus = 'open' | 'closed';

export type Ticket = {
  id: number;
  subject: string;
  status: TicketStatus;
};

export type TicketSummary = Ticket & {
  updatedAt: string | null;
};

export type TicketMessage = {
  id: number;
  authorName: string;
  isStaff: boolean;
  body: string;
  createdAt: string | null;
};

export type TicketDetails = Ticket & {
  messages: TicketMessage[];
};

export type TicketReply = {
  body: string;
  submission: { body: string; requestId: string } | null;
  sending: boolean;
  error: string | null;
  sentMessages: TicketMessage[];
};

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}
