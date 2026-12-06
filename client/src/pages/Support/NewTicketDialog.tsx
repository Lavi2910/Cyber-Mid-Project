import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { API } from '../../constants.ts';
import { pendingSubmission } from './pending-submission.ts';
import { isTicket, supportRequest } from './support-api.ts';
import { describeError } from './support-types.ts';
import type { Ticket } from './support-types.ts';

type NewTicketDialogProps = {
  open: boolean;
  userId: number;
  onSessionError: (error: unknown) => boolean;
  onDismiss: () => void;
  onCreated: (ticket: Ticket, dialogWasOpen: boolean) => void;
};

export function NewTicketDialog({
  open,
  userId,
  onSessionError,
  onDismiss,
  onCreated,
}: NewTicketDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, [open]);

  function dismiss() {
    if (!pending.current) {
      setSubject('');
      setBody('');
      setError(null);
      setCreatedId(null);
    }
    dialogRef.current?.close();
    onDismiss();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = { subject: subject.trim(), body: body.trim() };
    if (!draft.subject || !draft.body || pending.current) return;
    pending.current = true;
    setSaving(true);
    setError(null);
    setCreatedId(null);

    try {
      const submission = await pendingSubmission(userId, API.tickets, [draft.subject, draft.body]);
      const ticket = await supportRequest(API.tickets, isTicket, {
        method: 'POST',
        body: { ...draft, requestId: submission.requestId },
      });
      submission.complete();
      const dialogWasOpen = dialogRef.current?.open === true;
      setSubject('');
      setBody('');
      if (!dialogWasOpen) setCreatedId(ticket.id);
      dialogRef.current?.close();
      onCreated(ticket, dialogWasOpen);
    } catch (error: unknown) {
      if (!onSessionError(error)) setError(describeError(error));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  if (!open) {
    if (error) {
      return (
        <p className="support-error support-create-notice" role="alert">
          Could not create the ticket. {error} Open New ticket to retry.
        </p>
      );
    }
    if (saving || createdId !== null) {
      return (
        <p className="support-muted support-create-notice" role="status">
          {saving ? 'Creating ticket…' : `Ticket #${createdId} was created.`}
        </p>
      );
    }
    return null;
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
          >
            {saving ? 'Close' : 'Cancel'}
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
