import type { TicketStatus } from './support-types.ts';

const shortDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const dateAndTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function TicketStatusBadge({ status }: { status: TicketStatus }) {
  return (
    <span className="support-status" data-status={status}>
      {status === 'open' ? 'Open' : 'Closed'}
    </span>
  );
}

export function TicketTime({
  value,
  includeTime = false,
}: {
  value: string | null;
  includeTime?: boolean;
}) {
  if (!value) return <span>Date unavailable</span>;
  return (
    <time dateTime={value}>{(includeTime ? dateAndTime : shortDate).format(new Date(value))}</time>
  );
}
