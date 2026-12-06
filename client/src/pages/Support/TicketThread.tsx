import { useEffect, useRef, useState } from 'react';
import { API } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { TicketStatusBadge, TicketTime } from './TicketMeta.tsx';
import { describeError } from './support-types.ts';
import type { TicketDetails, TicketReply } from './support-types.ts';

type ThreadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; ticket: TicketDetails };

type TicketThreadProps = {
  ticketId: number;
  reply: TicketReply;
  onReplyChange: (body: string) => void;
  onReplySubmit: () => void;
};

export function TicketThread({ ticketId, reply, onReplyChange, onReplySubmit }: TicketThreadProps) {
  const [state, setState] = useState<ThreadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { body, sending, error: replyError, sentMessages } = reply;
  const messagesRef = useRef<HTMLDivElement>(null);
  const loadedMessages = state.status === 'ready' ? state.ticket.messages : [];
  const loadedIds = new Set(loadedMessages.map((message) => message.id));
  const messages = [
    ...loadedMessages,
    ...sentMessages.filter((message) => !loadedIds.has(message.id)),
  ];

  useEffect(() => {
    let active = true;
    api<TicketDetails>(API.ticket(ticketId))
      .then((ticket) => {
        if (active) setState({ status: 'ready', ticket });
      })
      .catch((error: unknown) => {
        if (active) setState({ status: 'error', message: describeError(error) });
      });
    return () => {
      active = false;
    };
  }, [ticketId, attempt]);

  useEffect(() => {
    const messages = messagesRef.current;
    if (messages) messages.scrollTop = messages.scrollHeight;
  }, [messages.length]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  }

  if (state.status === 'loading') {
    return (
      <p className="support-panel support-placeholder" role="status">
        Loading conversation…
      </p>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="support-panel support-placeholder">
        <p className="support-error" role="alert">
          Could not load the conversation. {state.message}
        </p>
        <button className="support-button support-button-secondary" type="button" onClick={retry}>
          Retry conversation
        </button>
      </div>
    );
  }

  const { ticket } = state;
  return (
    <section className="support-panel support-thread" aria-labelledby="ticket-subject">
      <header className="support-thread-header">
        <div>
          <p className="support-ticket-reference">Ticket #{ticket.id}</p>
          <h2 id="ticket-subject">{ticket.subject}</h2>
        </div>
        <TicketStatusBadge status={ticket.status} />
      </header>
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
