import { useEffect, useRef, useState, type FormEvent } from 'react';
import { API } from '../../constants.ts';
import { api, ApiError } from '../../lib/api.ts';
import { describeError, type Ticket } from './support-types.ts';

type NewTicketDialogProps = {
  onDismiss: () => void;
  onCreated: (ticket: Ticket) => void;
  onUnauthorized: () => void;
};

export function NewTicketDialog({ onDismiss, onCreated, onUnauthorized }: NewTicketDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const activeRef = useRef(true);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    activeRef.current = true;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      activeRef.current = false;
      dialog?.close();
    };
  }, []);

  function dismiss() {
    if (saving) return;
    dialogRef.current?.close();
    onDismiss();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !subject.trim() || !body.trim()) return;
    setSaving(true);
    setError('');

    try {
      const ticket = await api<Ticket>(API.tickets, {
        method: 'POST',
        body: { subject: subject.trim(), body: body.trim() },
      });
      if (!ticket?.id) throw new Error('The server returned an invalid ticket.');
      if (!activeRef.current) return;
      dialogRef.current?.close();
      onCreated(ticket);
    } catch (error: unknown) {
      if (!activeRef.current) return;
      if (error instanceof ApiError && error.status === 401) {
        onUnauthorized();
        return;
      }
      setError(describeError(error));
    } finally {
      if (activeRef.current) setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="support-dialog"
      aria-labelledby="new-ticket-heading"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <form onSubmit={submit} aria-busy={saving}>
        <h2 id="new-ticket-heading">New ticket</h2>
        <label htmlFor="new-ticket-subject">Subject</label>
        <input
          id="new-ticket-subject"
          value={subject}
          onChange={(event) => setSubject(event.target.value)}
          readOnly={saving}
          required
        />
        <label htmlFor="new-ticket-message">Message</label>
        <textarea
          id="new-ticket-message"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          readOnly={saving}
          rows={5}
          required
        />
        {error && (
          <p className="support-error" role="alert">
            Could not create the ticket. {error}
          </p>
        )}
        <div className="support-actions">
          <button className="support-secondary" type="button" onClick={dismiss} disabled={saving}>
            Cancel
          </button>
          <button
            className="support-primary"
            type="submit"
            disabled={saving || !subject.trim() || !body.trim()}
          >
            {saving ? 'Creating…' : 'Create ticket'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
