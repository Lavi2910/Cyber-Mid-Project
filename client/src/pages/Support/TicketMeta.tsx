import type { TicketStatus } from './support-types.ts';

const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className="support-status" data-status={status}>
      {status === 'open' ? 'Open' : 'Closed'}
    </span>
  );
}

export function TicketTime({ value }: { value: string | null }) {
  if (!value || Number.isNaN(Date.parse(value))) return <span>Date unavailable</span>;
  return <time dateTime={value}>{shortDate.format(new Date(value))}</time>;
}
