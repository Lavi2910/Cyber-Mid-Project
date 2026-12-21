import type { Ref } from 'react';
import { formatUsd } from '../../lib/format.ts';
import { accountLabel, isBastionAccount } from './transfer-form.ts';
import type { TransferDraft } from './transfer-form.ts';

type ReviewStepProps = {
  draft: TransferDraft;
  payeeName: string | null;
  isSending: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  onConfirm: () => void;
  onEdit: () => void;
};

// Step 2: the exact transfer that Confirm sends. Everything here comes from the frozen draft.
export function ReviewStep({
  draft,
  payeeName,
  isSending,
  headingRef,
  onConfirm,
  onEdit,
}: ReviewStepProps) {
  return (
    <div className="transfer__review" aria-busy={isSending}>
      <h2 ref={headingRef} tabIndex={-1} className="transfer__step-title">
        Review your transfer
      </h2>
      <dl className="transfer__summary">
        <div>
          <dt>From</dt>
          <dd>{accountLabel(draft.account)}</dd>
        </div>
        <div>
          <dt>To</dt>
          <dd>
            <span className="transfer__summary-strong">{draft.toAccountNumber}</span>
            <span className="transfer__summary-note">
              {payeeName ?? 'Not a saved payee'} ·{' '}
              {isBastionAccount(draft.toAccountNumber) ? 'Bastion Bank' : 'Another bank'}
            </span>
          </dd>
        </div>
        <div>
          <dt>Amount</dt>
          <dd className="transfer__summary-amount">{formatUsd(draft.amountCents)}</dd>
        </div>
        <div>
          <dt>Reference</dt>
          <dd>{draft.description || 'Transfer (default)'}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>Today, sent immediately</dd>
        </div>
      </dl>

      {isSending && (
        <p className="transfer__status" role="status">
          Sending your transfer…
        </p>
      )}

      <div className="transfer__actions">
        <button
          type="button"
          className="transfer__button transfer__button--primary"
          onClick={onConfirm}
          disabled={isSending}
        >
          {isSending ? 'Sending…' : 'Confirm transfer'}
        </button>
        <button type="button" className="transfer__button" onClick={onEdit} disabled={isSending}>
          Edit
        </button>
      </div>
    </div>
  );
}
