import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { API } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import {
  classifyAdminSupportError,
  parseAdminTickets,
  parseTicketDetails,
  parseTicketMessage,
  type AdminTicketSummary,
  type TicketDetails,
} from './admin-support-data.ts';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong.';
}

export function AdminSupportPage() {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<AdminTicketSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [thread, setThread] = useState<TicketDetails | null>(null);
  const [listError, setListError] = useState('');
  const [threadError, setThreadError] = useState('');
  const [replyError, setReplyError] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const listRequestId = useRef(0);
  const requestId = useRef(0);
  const selectedIdRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  const handleError = useCallback(
    (error: unknown) => {
      const action = classifyAdminSupportError(error);
      if (action.type === 'redirect') {
        navigate(action.path, { replace: true });
        return true;
      }
      return false;
    },
    [navigate],
  );

  const loadTickets = useCallback(async () => {
    const currentRequest = ++listRequestId.current;
    setListError('');
    try {
      const data = parseAdminTickets(await api<unknown>(API.adminTickets));
      if (currentRequest !== listRequestId.current) return;
      setTickets(data);
      setSelectedId((current) => current ?? data[0]?.id ?? null);
    } catch (error: unknown) {
      if (currentRequest !== listRequestId.current) return;
      if (!handleError(error)) setListError(describeError(error));
    }
  }, [handleError]);

  const loadThread = useCallback(
    async (ticketId: number, preserveReplyError = false) => {
      const currentRequest = ++requestId.current;
      setThread(null);
      setThreadError('');
      if (!preserveReplyError) setReplyError('');
      try {
        const data = parseTicketDetails(await api<unknown>(API.ticket(ticketId)));
        if (currentRequest === requestId.current) setThread(data);
      } catch (error: unknown) {
        if (currentRequest !== requestId.current || handleError(error)) return;
        setThreadError(describeError(error));
      }
    },
    [handleError],
  );

  useEffect(() => {
    mountedRef.current = true;
    void loadTickets();
    return () => {
      mountedRef.current = false;
      listRequestId.current += 1;
      requestId.current += 1;
    };
  }, [loadTickets]);

  useEffect(() => {
    if (selectedId !== null) {
      selectedIdRef.current = selectedId;
      void loadThread(selectedId);
    }
  }, [loadThread, selectedId]);

  function selectTicket(ticketId: number) {
    if (sending || ticketId === selectedIdRef.current) return;
    selectedIdRef.current = ticketId;
    setDraft('');
    setReplyError('');
    setSelectedId(ticketId);
  }

  async function sendReply(event: React.FormEvent) {
    event.preventDefault();
    if (!thread || !draft.trim() || sending) return;
    setSending(true);
    setReplyError('');
    try {
      const message = parseTicketMessage(
        await api<unknown>(API.ticketMessages(thread.id), {
          method: 'POST',
          body: { body: draft },
          expectedStatus: 201,
        }),
      );
      if (!mountedRef.current) return;
      if (selectedIdRef.current === thread.id) {
        setThread({ ...thread, messages: [...thread.messages, message] });
      }
      setDraft('');
      await loadTickets();
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      if (handleError(error)) return;
      setReplyError(describeError(error));
      if (error instanceof ApiError && error.status === 409) await loadThread(thread.id, true);
    } finally {
      if (mountedRef.current) setSending(false);
    }
  }

  return (
    <section className="admin-support" aria-labelledby="admin-support-heading">
      <header className="admin-page-header">
        <h1 id="admin-support-heading">Support inbox</h1>
        <p>Review customer conversations and reply to open tickets.</p>
      </header>

      <div className="admin-support-layout">
        <aside className="admin-support-list" aria-label="Support tickets">
          {tickets === null && !listError && <p className="admin-support-note">Loading tickets…</p>}
          {listError && (
            <div className="admin-error" role="alert">
              <p>{listError}</p>
              <button className="admin-button" type="button" onClick={() => void loadTickets()}>
                Retry
              </button>
            </div>
          )}
          {tickets?.length === 0 && <p className="admin-support-note">No support tickets.</p>}
          {tickets && tickets.length > 0 && (
            <ul>
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <button
                    type="button"
                    className="admin-support-ticket"
                    aria-pressed={ticket.id === selectedId}
                    disabled={sending}
                    onClick={() => selectTicket(ticket.id)}
                  >
                    <span>
                      #{ticket.id} · {ticket.customerName}
                    </span>
                    <strong>{ticket.subject}</strong>
                    <small>
                      {ticket.status} · {new Date(ticket.updatedAt).toLocaleString()}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="admin-support-thread" aria-live="polite">
          {selectedId === null && <p className="admin-support-note">Select a ticket.</p>}
          {selectedId !== null && !thread && !threadError && (
            <p className="admin-support-note">Loading conversation…</p>
          )}
          {threadError && (
            <div className="admin-error" role="alert">
              <p>{threadError}</p>
              <button
                className="admin-button"
                type="button"
                onClick={() => selectedId !== null && void loadThread(selectedId)}
              >
                Retry
              </button>
            </div>
          )}
          {thread && (
            <>
              <header className="admin-support-thread-header">
                <div>
                  <small>Ticket #{thread.id}</small>
                  <h2>{thread.subject}</h2>
                </div>
                <span className="admin-status" data-status={thread.status}>
                  {thread.status}
                </span>
              </header>
              <ol className="admin-support-messages">
                {thread.messages.map((message) => (
                  <li key={message.id} data-staff={message.isStaff}>
                    <strong>{message.authorName}</strong>
                    {message.isStaff && <small>Staff</small>}
                    <p>{message.body}</p>
                    <time dateTime={message.createdAt}>
                      {new Date(message.createdAt).toLocaleString()}
                    </time>
                  </li>
                ))}
              </ol>
              {replyError && (
                <p className="admin-support-reply-error" role="alert">
                  {replyError}
                </p>
              )}
              {thread.status === 'closed' ? (
                <p className="admin-support-note">This ticket is closed.</p>
              ) : (
                <form className="admin-support-reply" onSubmit={sendReply}>
                  <label htmlFor="admin-support-reply">Reply</label>
                  <textarea
                    id="admin-support-reply"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    disabled={sending}
                  />
                  <button
                    className="admin-support-send"
                    type="submit"
                    disabled={sending || !draft.trim()}
                  >
                    {sending ? 'Sending…' : 'Send reply'}
                  </button>
                </form>
              )}
            </>
          )}
        </section>
      </div>
    </section>
  );
}
