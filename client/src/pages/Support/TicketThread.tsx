import { useEffect, useRef, useState, type FormEvent } from 'react';
import { API } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { TicketStatusBadge, TicketTime } from './TicketMeta.tsx';
import { describeError, type TicketDetails, type TicketMessage } from './support-types.ts';

type TicketThreadProps = {
  ticketId: number;
  onReplying: (replying: boolean) => void;
  onTicketChanged: () => void;
  onUnauthorized: () => void;
};

export function TicketThread({
  ticketId,
  onReplying,
  onTicketChanged,
  onUnauthorized,
}: TicketThreadProps) {
  const [ticket, setTicket] = useState<TicketDetails | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reply, setReply] = useState('');
  const [replyError, setReplyError] = useState('');
  const [sending, setSending] = useState(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(true);

  useEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api<TicketDetails>(API.ticket(ticketId))
      .then((data) => {
        if (data?.id !== ticketId || !Array.isArray(data.messages)) {
          throw new Error('The server returned an invalid conversation.');
        }
        if (active) setTicket(data);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.status === 401) {
          onUnauthorized();
          return;
        }
        setLoadError(describeError(error));
      });
    return () => {
      active = false;
    };
  }, [onUnauthorized, ticketId]);

  useEffect(() => {
    const messages = messagesRef.current;
    if (messages) messages.scrollTop = messages.scrollHeight;
  }, [ticket?.messages.length]);

  async function sendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = reply.trim();
    if (!ticket || ticket.status !== 'open' || !body || sending) return;

    setSending(true);
    onReplying(true);
    setReplyError('');
    try {
      const message = await api<TicketMessage>(API.ticketMessages(ticket.id), {
        method: 'POST',
        body: { body },
      });
      if (!message?.id) throw new Error('The server returned an invalid reply.');
      if (!activeRef.current) return;
      setTicket({ ...ticket, messages: [...ticket.messages, message] });
      setReply('');
      onTicketChanged();

      try {
        const current = await api<TicketDetails>(API.ticket(ticket.id));
        if (current?.id !== ticket.id || !Array.isArray(current.messages)) {
          throw new Error('The server returned an invalid conversation.');
        }
        if (activeRef.current) setTicket(current);
      } catch (refreshError: unknown) {
        if (!activeRef.current) return;
        if (refreshError instanceof ApiError && refreshError.status === 401) {
          onUnauthorized();
        }
        // The confirmed reply remains visible if the refresh itself fails.
      }
    } catch (error: unknown) {
      if (!activeRef.current) return;
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized();
        return;
      }
      setReplyError(describeError(error));
      // The ticket may have been closed since this conversation was loaded.
      try {
        const current = await api<TicketDetails>(API.ticket(ticket.id));
        if (current?.id !== ticket.id || !Array.isArray(current.messages)) {
          throw new Error('The server returned an invalid conversation.', { cause: error });
        }
        if (!activeRef.current) return;
        setTicket(current);
      } catch (refreshError: unknown) {
        if (!activeRef.current) return;
        if (refreshError instanceof ApiError && refreshError.status === 401) {
          onUnauthorized();
          return;
        }
        // Keep the existing conversation, draft and original submission error.
      }
      onTicketChanged();
    } finally {
      if (activeRef.current) {
        setSending(false);
        onReplying(false);
      }
    }
  }

  if (loadError) {
    return (
      <p className="support-panel support-thread-note support-error" role="alert">
        Could not load the conversation. {loadError}
      </p>
    );
  }

  if (!ticket) {
    return (
      <p className="support-panel support-thread-note" role="status">
        Loading conversation…
      </p>
    );
  }

  const openedAt = ticket.messages[0]?.createdAt;
  return (
    <section className="support-panel support-thread" aria-labelledby="ticket-subject">
      <header className="support-thread-header">
        <div>
          <h2 id="ticket-subject">{ticket.subject}</h2>
          <small>
            Ticket #{ticket.id}
            {openedAt && (
              <>
                {' '}
                · Opened <TicketTime value={openedAt} />
              </>
            )}
          </small>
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
          <p>There are no messages on this ticket yet.</p>
        ) : (
          <ol aria-live="polite">
            {ticket.messages.map((message) => (
              <li key={message.id} className="support-message" data-staff={message.isStaff}>
                {message.isStaff && <small>{message.authorName} · Bastion support</small>}
                <p>{message.body}</p>
              </li>
            ))}
          </ol>
        )}
      </div>

      {replyError && (
        <p className="support-error" role="alert">
          Could not send the reply. {replyError}
        </p>
      )}
      {ticket.status === 'closed' ? (
        <p className="support-reply">This ticket is closed.</p>
      ) : (
        <form className="support-reply" onSubmit={sendReply} aria-busy={sending}>
          <label htmlFor="ticket-reply">Reply</label>
          <div className="support-formatting" role="group" aria-label="Message formatting">
            <button type="button" disabled aria-label="Bold">
              <strong>B</strong>
            </button>
            <button type="button" disabled aria-label="Italic">
              <i>I</i>
            </button>
            <button type="button" disabled aria-label="Insert link">
              ↗
            </button>
          </div>
          <textarea
            id="ticket-reply"
            rows={3}
            placeholder="Write a message"
            value={reply}
            onChange={(event) => setReply(event.target.value)}
            readOnly={sending}
            required
          />
          <div className="support-actions">
            <button className="support-attachment" type="button" disabled>
              Attach file
            </button>
            <button className="support-primary" type="submit" disabled={sending || !reply.trim()}>
              {sending ? 'Sending…' : 'Send'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
