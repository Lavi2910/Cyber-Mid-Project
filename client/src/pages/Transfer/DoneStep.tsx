import type { Ref } from 'react';
import { Link } from 'react-router';
import { ROUTES } from '../../constants.ts';
import { formatUsd } from '../../lib/format.ts';
import { accountLabel } from './transfer-form.ts';
import type { TransferDraft } from './transfer-form.ts';
import type { TransferResult } from './transfer-types.ts';

type DoneStepProps = {
  draft: TransferDraft;
  result: TransferResult;
  headingRef: Ref<HTMLHeadingElement>;
  onNewTransfer: () => void;
};

// Step 3: what the server confirmed. The reference and balance are the server's own values.
export function DoneStep({ draft, result, headingRef, onNewTransfer }: DoneStepProps) {
  return (
    <div className="transfer__done">
      <h2 ref={headingRef} tabIndex={-1} className="transfer__step-title">
        Transfer sent
      </h2>
      <p className="transfer__done-text" role="status">
        {formatUsd(draft.amountCents)} was sent to {draft.toAccountNumber}.
      </p>
      <dl className="transfer__summary">
        <div>
          <dt>Reference</dt>
          <dd className="transfer__summary-strong">{result.ref}</dd>
        </div>
        <div>
          <dt>New balance</dt>
          <dd>
            <span className="transfer__summary-amount">{formatUsd(result.balanceAfterCents)}</span>
            <span className="transfer__summary-note">{accountLabel(draft.account)}</span>
          </dd>
        </div>
      </dl>
      <div className="transfer__actions">
        <button
          type="button"
          className="transfer__button transfer__button--primary"
          onClick={onNewTransfer}
        >
          Make another transfer
        </button>
        <Link to={ROUTES.overview} className="transfer__button">
          Back to Overview
        </Link>
      </div>
    </div>
  );
}
