import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { API } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { TicketStatusBadge, TicketTime } from './TicketMeta.tsx';
import { describeError } from './support-types.ts';
import type { TicketDetails, TicketMessage } from './support-types.ts';

type ThreadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; ticket: TicketDetails };

type TicketThreadProps = {
  ticketId: number;
  onReplySaved: () => void;
};

export function TicketThread({ ticketId, onReplySaved }: TicketThreadProps) {
  const [state, setState] = useState<ThreadState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const pending = useRef(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const messageCount = state.status === 'ready' ? state.ticket.messages.length : 0;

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
  }, [messageCount]);

  function retry() {
    setState({ status: 'loading' });
    setAttempt((current) => current + 1);
  }

  async function sendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() || pending.current) return;
    pending.current = true;
    setSending(true);
    setReplyError(null);

    try {
      const message = await api<TicketMessage>(API.ticketMessages(ticketId), {
        method: 'POST',
        body: { body: body.trim() },
      });
      setState((current) =>
        current.status === 'ready'
          ? {
              status: 'ready',
              ticket: { ...current.ticket, messages: [...current.ticket.messages, message] },
            }
          : current,
      );
      setBody('');
      onReplySaved();
    } catch (error: unknown) {
      setReplyError(describeError(error));
    } finally {
      pending.current = false;
      setSending(false);
    }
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
        {ticket.messages.length === 0 ? (
          <p className="support-muted">There are no messages on this ticket yet.</p>
        ) : (
          <ol aria-live="polite">
            {ticket.messages.map((message) => (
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
      <form className="support-reply" onSubmit={sendReply} aria-busy={sending}>
        <label htmlFor="ticket-reply">Reply</label>
        <textarea
          id="ticket-reply"
          rows={3}
          placeholder="Write a reply…"
          value={body}
          onChange={(event) => setBody(event.target.value)}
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
