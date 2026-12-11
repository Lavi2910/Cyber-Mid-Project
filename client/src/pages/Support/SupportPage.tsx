import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { API, ROUTES } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { NewTicketDialog } from './NewTicketDialog.tsx';
import { TicketTime } from './TicketMeta.tsx';
import { TicketThread } from './TicketThread.tsx';
import { describeError, type TicketSummary } from './support-types.ts';
import './support.css';

export function SupportPage() {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [listError, setListError] = useState('');
  const [creating, setCreating] = useState(false);
  const [replying, setReplying] = useState(false);
  const listRequest = useRef(0);

  const handleUnauthorized = useCallback(() => {
    navigate(ROUTES.login, { replace: true });
  }, [navigate]);

  const loadTickets = useCallback(async () => {
    const request = ++listRequest.current;
    try {
      const data = await api<TicketSummary[]>(API.tickets);
      if (!Array.isArray(data)) throw new Error('The server returned an invalid ticket list.');
      if (request !== listRequest.current) return;
      setTickets(data);
      setSelectedId((current) => current ?? data[0]?.id ?? null);
      setListError('');
    } catch (error: unknown) {
      if (request !== listRequest.current) return;
      if (error instanceof ApiError && error.status === 401) {
        handleUnauthorized();
        return;
      }
      setListError(describeError(error));
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    void loadTickets();
    return () => {
      listRequest.current += 1;
    };
  }, [loadTickets]);

  return (
    <main className="support" aria-labelledby="support-heading">
      <header className="support-heading">
        <h1 id="support-heading">Support</h1>
        <button
          className="support-primary"
          type="button"
          onClick={() => setCreating(true)}
          disabled={replying}
        >
          New ticket
        </button>
      </header>

      <div className="support-layout">
        <aside className="support-panel support-inbox" aria-label="Your tickets">
          {tickets === null && !listError && <p role="status">Loading tickets…</p>}
          {listError && (
            <p className="support-error" role="alert">
              Could not load tickets. {listError}
            </p>
          )}
          {tickets?.length === 0 && <p>You don’t have any tickets yet.</p>}
          {tickets && tickets.length > 0 && (
            <ul className="support-ticket-list">
              {tickets.map((ticket) => (
                <li key={ticket.id}>
                  <button
                    className="support-ticket"
                    type="button"
                    aria-pressed={ticket.id === selectedId}
                    disabled={replying}
                    onClick={() => setSelectedId(ticket.id)}
                  >
                    <strong>{ticket.subject}</strong>
                    <small>
                      #{ticket.id} ·{' '}
                      {ticket.status === 'closed' ? (
                        'Closed'
                      ) : (
                        <TicketTime value={ticket.updatedAt} />
                      )}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        {selectedId === null ? (
          <p className="support-panel support-thread-note">
            Select a ticket to view the conversation.
          </p>
        ) : (
          <TicketThread
            key={selectedId}
            ticketId={selectedId}
            onReplying={setReplying}
            onTicketChanged={() => void loadTickets()}
            onUnauthorized={handleUnauthorized}
          />
        )}
      </div>

      {creating && (
        <NewTicketDialog
          onDismiss={() => setCreating(false)}
          onUnauthorized={handleUnauthorized}
          onCreated={(ticket) => {
            setCreating(false);
            setSelectedId(ticket.id);
            void loadTickets();
          }}
        />
      )}
    </main>
  );
}
