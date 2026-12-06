import { useEffect, useRef, useState } from 'react';
import { API } from '../../constants.ts';
import { isTicketDetails, supportRequest } from './support-api.ts';
import { TicketStatusBadge, TicketTime } from './TicketMeta.tsx';
import { describeError } from './support-types.ts';
import type { TicketDetails, TicketReply } from './support-types.ts';

type ThreadState = {
  ticket: TicketDetails | null;
  completedRevision: number | null;
  error: string | null;
};

type TicketThreadProps = {
  ticketId: number;
  revision: number;
  onRefresh: () => void;
  onSessionError: (error: unknown) => boolean;
  reply: TicketReply;
  onReplyChange: (body: string) => void;
  onReplySubmit: () => void;
};

export function TicketThread({
  ticketId,
  revision,
  onRefresh,
  onSessionError,
  reply,
  onReplyChange,
  onReplySubmit,
}: TicketThreadProps) {
  const [{ ticket, completedRevision, error }, setState] = useState<ThreadState>({
    ticket: null,
    completedRevision: null,
    error: null,
  });
  const loading = completedRevision !== revision;
  const { body, sending, error: replyError, sentMessages } = reply;
  const messagesRef = useRef<HTMLDivElement>(null);
  const loadedMessages = ticket?.messages ?? [];
  const loadedIds = new Set(loadedMessages.map((message) => message.id));
  const messages = [
    ...loadedMessages,
    ...sentMessages.filter((message) => !loadedIds.has(message.id)),
  ];

  useEffect(() => {
    let active = true;
    supportRequest(API.ticket(ticketId), isTicketDetails)
      .then((ticket) => {
        if (active) setState({ ticket, completedRevision: revision, error: null });
      })
      .catch((error: unknown) => {
        if (active && !onSessionError(error)) {
          setState((current) => ({
            ...current,
            completedRevision: revision,
            error: describeError(error),
          }));
        }
      });
    return () => {
      active = false;
    };
  }, [ticketId, revision, onSessionError]);

  useEffect(() => {
    const messages = messagesRef.current;
    if (messages) messages.scrollTop = messages.scrollHeight;
  }, [messages.length]);

  if (!ticket && loading) {
    return (
      <p className="support-panel support-placeholder" role="status">
        Loading conversation…
      </p>
    );
  }

  const loadError = !loading && error !== null && (
    <div className="support-list-note">
      <p className="support-error" role="alert">
        {ticket ? 'Could not refresh the conversation.' : 'Could not load the conversation.'}{' '}
        {error}
      </p>
      <button className="support-button support-button-secondary" type="button" onClick={onRefresh}>
        Retry conversation
      </button>
    </div>
  );

  if (!ticket) {
    return <div className="support-panel">{loadError}</div>;
  }

  return (
    <section className="support-panel support-thread" aria-labelledby="ticket-subject">
      <header className="support-thread-header">
        <div>
          <p className="support-ticket-reference">Ticket #{ticket.id}</p>
          <h2 id="ticket-subject">{ticket.subject}</h2>
        </div>
        <TicketStatusBadge status={ticket.status} />
      </header>
      {loading && (
        <p className="support-list-note support-muted" role="status">
          Refreshing conversation…
        </p>
      )}
      {loadError}
      <div
        ref={messagesRef}
        className="support-messages"
        role="region"
        aria-label="Conversation messages"
        tabIndex={0}
      >
        {messages.length === 0 ? (
          <p className="support-muted">There are no messages on this ticket yet.</p>
        ) : (
          <ol aria-live="polite">
            {messages.map((message) => (
              <li key={message.id} className="support-message" data-staff={message.isStaff}>
                <div className="support-message-meta">
                  <strong>{message.authorName}</strong>
                  {message.isStaff && <span className="support-staff-label">Support staff</span>}
                  <TicketTime value={message.createdAt} includeTime />
                </div>
                <p>{message.body}</p>
              </li>
            ))}
          </ol>
        )}
      </div>
      <form
        className="support-reply"
        onSubmit={(event) => {
          event.preventDefault();
          onReplySubmit();
        }}
        aria-busy={sending}
      >
        <label htmlFor="ticket-reply">Reply</label>
        <textarea
          id="ticket-reply"
          rows={3}
          placeholder="Write a reply…"
          value={body}
          onChange={(event) => onReplyChange(event.target.value)}
          readOnly={sending}
          required
        />
        {replyError && (
          <p className="support-error" role="alert">
            Could not send the reply. {replyError}
          </p>
        )}
        <div className="support-actions support-reply-actions">
          <button className="support-button support-button-secondary" type="button" disabled>
            Attach file
          </button>
          <button
            className="support-button support-button-primary"
            type="submit"
            disabled={sending || !body.trim()}
          >
            {sending ? 'Sending…' : 'Send reply'}
          </button>
        </div>
      </form>
    </section>
  );
}
