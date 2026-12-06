import { useCallback, useEffect, useRef, useState } from 'react';
import { API, TICKET_REPLY_TIMEOUT_MS } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { NewTicketDialog } from './NewTicketDialog.tsx';
import { TicketStatusBadge, TicketTime } from './TicketMeta.tsx';
import { TicketThread } from './TicketThread.tsx';
import { describeError } from './support-types.ts';
import type { Ticket, TicketMessage, TicketReply, TicketSummary } from './support-types.ts';
import './support.css';

const EMPTY_REPLY: TicketReply = {
  body: '',
  submission: null,
  sending: false,
  error: null,
  sentMessages: [],
};

export function SupportPage() {
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [threadRevision, setThreadRevision] = useState(0);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [replies, setReplies] = useState<Record<number, TicketReply>>({});
  const listRequest = useRef(0);
  const pendingReplies = useRef(new Set<number>());

  const loadTickets = useCallback(async () => {
    const request = ++listRequest.current;
    setListLoading(true);
    setListError(null);

    try {
      const data = await api<TicketSummary[]>(API.tickets);
      if (request !== listRequest.current) return;
      setTickets(data);
      setSelectedId((selected) => selected ?? data[0]?.id ?? null);
    } catch (error: unknown) {
      if (request === listRequest.current) setListError(describeError(error));
    } finally {
      if (request === listRequest.current) setListLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTickets();
    return () => {
      listRequest.current += 1;
    };
  }, [loadTickets]);

  function handleCreated(ticket: Ticket, dialogWasOpen: boolean) {
    setCreating(false);
    if (dialogWasOpen) setSelectedId(ticket.id);
    void loadTickets();
  }

  function refreshThread() {
    setThreadRevision((revision) => revision + 1);
    void loadTickets();
  }

  function selectTicket(ticketId: number) {
    if (ticketId === selectedId) refreshThread();
    else setSelectedId(ticketId);
  }

  function updateReply(ticketId: number, changes: Partial<TicketReply>) {
    setReplies((current) => ({
      ...current,
      [ticketId]: { ...(current[ticketId] ?? EMPTY_REPLY), ...changes },
    }));
  }

  async function sendReply(ticketId: number) {
    const reply = replies[ticketId];
    const body = reply?.body.trim();
    if (!body || pendingReplies.current.has(ticketId)) return;
    const request =
      reply.submission?.body === body ? reply.submission : { body, requestId: crypto.randomUUID() };
    const signal = AbortSignal.timeout(TICKET_REPLY_TIMEOUT_MS);
    pendingReplies.current.add(ticketId);
    updateReply(ticketId, { submission: request, sending: true, error: null });

    try {
      const message = await api<TicketMessage>(API.ticketMessages(ticketId), {
        method: 'POST',
        body: request,
        signal,
      });
      updateReply(ticketId, {
        body: '',
        submission: null,
        sending: false,
        sentMessages: [...reply.sentMessages, message],
      });
      void loadTickets();
    } catch (error: unknown) {
      updateReply(ticketId, {
        sending: false,
        error: signal.aborted ? 'The request timed out. Try again.' : describeError(error),
      });
    } finally {
      pendingReplies.current.delete(ticketId);
    }
  }

  return (
    <main className="support" aria-labelledby="support-heading">
      <header className="support-header">
        <div>
          <h1 id="support-heading">Support</h1>
          <p>Open a support ticket or follow up on a conversation.</p>
        </div>
        <button
          className="support-button support-button-primary"
          type="button"
          onClick={() => setCreating(true)}
        >
          <span className="support-plus" aria-hidden="true">
            +
          </span>
          New ticket
        </button>
      </header>
      <NewTicketDialog
        open={creating}
        onDismiss={() => setCreating(false)}
        onCreated={handleCreated}
      />

      <div className="support-layout">
        <aside
          className="support-panel support-inbox"
          aria-labelledby="tickets-heading"
          aria-busy={listLoading}
        >
          <div className="support-inbox-header">
            <h2 id="tickets-heading">Your tickets</h2>
            {tickets && <span className="support-count">{tickets.length}</span>}
          </div>
          {listLoading && (
            <p className="support-list-note support-muted" role="status">
              {tickets ? 'Refreshing tickets…' : 'Loading tickets…'}
            </p>
          )}
          {listError && (
            <div className="support-list-note">
              <p className="support-error" role="alert">
                {tickets ? 'Could not refresh tickets.' : 'Could not load tickets.'} {listError}
              </p>
              <button
                className="support-button support-button-secondary"
                type="button"
                onClick={() => void loadTickets()}
              >
                Retry ticket list
              </button>
            </div>
          )}
          {tickets?.length === 0 && !listLoading && !listError && (
            <p className="support-list-note support-muted">You don’t have any tickets yet.</p>
          )}
          {tickets && tickets.length > 0 && (
            <ul className="support-ticket-list">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <button
                    className="support-ticket"
                    type="button"
                    aria-pressed={ticket.id === selectedId}
                    onClick={() => selectTicket(ticket.id)}
                  >
                    <span className="support-ticket-meta">
                      <span className="support-ticket-reference">#{ticket.id}</span>
                      <TicketStatusBadge status={ticket.status} />
                    </span>
                    <span className="support-ticket-subject">{ticket.subject}</span>
                    <span className="support-ticket-date">
                      Updated <TicketTime value={ticket.updatedAt} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        {selectedId === null ? (
          <div className="support-panel support-placeholder">
            <h2>Conversation</h2>
            <p className="support-muted">Choose a ticket to read its messages.</p>
          </div>
        ) : (
          <TicketThread
            key={selectedId}
            ticketId={selectedId}
            revision={threadRevision}
            onRefresh={refreshThread}
            reply={replies[selectedId] ?? EMPTY_REPLY}
            onReplyChange={(body) => updateReply(selectedId, { body })}
            onReplySubmit={() => void sendReply(selectedId)}
          />
        )}
      </div>
    </main>
  );
}
