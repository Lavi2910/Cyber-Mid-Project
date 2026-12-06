import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { API } from '../../constants.ts';
import { api } from '../../lib/api.ts';
import { describeError } from './support-types.ts';
import type { Ticket } from './support-types.ts';

type NewTicketDialogProps = {
  onDismiss: () => void;
  onCreated: (ticket: Ticket) => void;
};

export function NewTicketDialog({ onDismiss, onCreated }: NewTicketDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function dismiss() {
    if (pending.current) return;
    dialogRef.current?.close();
    onDismiss();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!subject.trim() || !body.trim() || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);

    try {
      const ticket = await api<Ticket>(API.tickets, {
        method: 'POST',
        body: { subject: subject.trim(), body: body.trim() },
      });
      dialogRef.current?.close();
      onCreated(ticket);
    } catch (error: unknown) {
      setError(describeError(error));
    } finally {
      pending.current = false;
      setSaving(false);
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
      <form className="support-dialog-form" onSubmit={submit} aria-busy={saving}>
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
          <button
            className="support-button support-button-secondary"
            type="button"
            onClick={dismiss}
            disabled={saving}
          >
            Cancel
          </button>
          <button
            className="support-button support-button-primary"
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
