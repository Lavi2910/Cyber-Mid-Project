import type { FormEvent, Ref } from 'react';
import { Link } from 'react-router';
import { ROUTES, TRANSFER_DESCRIPTION_MAX_LENGTH } from '../../constants.ts';
import { formatUsd } from '../../lib/format.ts';
import type { TransferAccount } from './transfer-types.ts';
import {
  accountLabel,
  descriptionLength,
  isBastionAccount,
  normalizeAccountNumber,
} from './transfer-form.ts';
import type { FieldErrors, FormValues } from './transfer-form.ts';

// Why the last request failed. `isUncertain`: there was no clear answer, so the money may
// or may not have moved.
export type SubmitError = { message: string; isUncertain: boolean };

type TextField = 'toAccountNumber' | 'amount' | 'description';

type DetailsFormProps = {
  accounts: TransferAccount[];
  account: TransferAccount;
  values: FormValues;
  errors: FieldErrors;
  payeeName: string | null;
  submitError: SubmitError | null;
  alertRef: Ref<HTMLDivElement>;
  onAccountChange: (accountId: number) => void;
  onChange: (field: TextField, value: string) => void;
  onReview: () => void;
};

// "10 Dec 2026": every transfer happens now, so the date is always today.
const longDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

// Says exactly which number will be sent, so a 6-digit entry visibly becomes 099-NNNNNN.
function destinationHint(input: string): string {
  const accountNumber = normalizeAccountNumber(input);
  if (accountNumber === null) {
    return 'Enter 6 digits for a Bastion account, or a full number like 010-109001.';
  }
  return isBastionAccount(accountNumber)
    ? `Will be sent to ${accountNumber} (Bastion Bank).`
    : `Will be sent to ${accountNumber} (another bank). Bastion Bank cannot check this number.`;
}

// Links a field to its hint and, when there is one, its error message.
function describedBy(...ids: (string | false)[]): string {
  return ids.filter(Boolean).join(' ');
}

// Step 1: the form. Enter in any field or the button goes to Review.
export function DetailsForm({
  accounts,
  account,
  values,
  errors,
  payeeName,
  submitError,
  alertRef,
  onAccountChange,
  onChange,
  onReview,
}: DetailsFormProps) {
  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    onReview();
  }

  return (
    <form className="transfer__form" noValidate onSubmit={handleSubmit}>
      <h2 className="transfer__visually-hidden">Transfer details</h2>

      {submitError && (
        <div
          ref={alertRef}
          tabIndex={-1}
          className={`transfer__alert${submitError.isUncertain ? ' transfer__alert--warning' : ''}`}
          role="alert"
        >
          <p className="transfer__alert-text">{submitError.message}</p>
          {submitError.isUncertain && (
            <p className="transfer__alert-text">
              We could not confirm whether this transfer went through.{' '}
              <Link to={ROUTES.transactions}>Check Transactions</Link> before you try again.
            </p>
          )}
        </div>
      )}

      <div className="transfer__field">
        <label htmlFor="transfer-from" className="transfer__label">
          From
        </label>
        <select
          id="transfer-from"
          className="transfer__input"
          value={account.id}
          onChange={(event) => onAccountChange(Number(event.target.value))}
        >
          {accounts.map((option) => (
            <option key={option.id} value={option.id}>
              {accountLabel(option)} - {formatUsd(option.balanceCents)}
            </option>
          ))}
        </select>
      </div>

      <div className="transfer__row">
        <div className="transfer__field">
          <label htmlFor="transfer-to" className="transfer__label">
            To account number
          </label>
          <input
            id="transfer-to"
            className="transfer__input"
            value={values.toAccountNumber}
            onChange={(event) => onChange('toAccountNumber', event.target.value)}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={errors.toAccountNumber ? true : undefined}
            aria-describedby={describedBy(
              errors.toAccountNumber !== undefined && 'transfer-to-error',
              'transfer-to-hint',
            )}
          />
          {errors.toAccountNumber && (
            <p id="transfer-to-error" className="transfer__field-error">
              {errors.toAccountNumber}
            </p>
          )}
          <p id="transfer-to-hint" className="transfer__hint">
            {destinationHint(values.toAccountNumber)}
          </p>
        </div>

        <div className="transfer__field">
          <label htmlFor="transfer-payee" className="transfer__label">
            Payee name
          </label>
          {/* Derived from the account number, never typed, so it cannot go stale. */}
          <output id="transfer-payee" className="transfer__input transfer__input--readonly">
            {payeeName ?? 'Not a saved payee'}
          </output>
        </div>
      </div>

      <div className="transfer__row">
        <div className="transfer__field">
          <label htmlFor="transfer-amount" className="transfer__label">
            Amount (USD)
          </label>
          <input
            id="transfer-amount"
            className="transfer__input transfer__input--amount"
            value={values.amount}
            onChange={(event) => onChange('amount', event.target.value)}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.00"
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={errors.amount ? 'transfer-amount-error' : undefined}
          />
          {errors.amount && (
            <p id="transfer-amount-error" className="transfer__field-error">
              {errors.amount}
            </p>
          )}
        </div>

        <div className="transfer__field">
          <label htmlFor="transfer-date" className="transfer__label">
            Date
          </label>
          <output id="transfer-date" className="transfer__input transfer__input--readonly">
            {longDate.format(new Date())} (today)
          </output>
        </div>
      </div>

      <div className="transfer__field">
        <label htmlFor="transfer-reference" className="transfer__label">
          Reference (shown to the payee)
        </label>
        <input
          id="transfer-reference"
          className="transfer__input"
          value={values.description}
          onChange={(event) => onChange('description', event.target.value)}
          autoComplete="off"
          aria-invalid={errors.description ? true : undefined}
          aria-describedby={describedBy(
            errors.description !== undefined && 'transfer-reference-error',
            'transfer-reference-count',
          )}
        />
        {errors.description && (
          <p id="transfer-reference-error" className="transfer__field-error">
            {errors.description}
          </p>
        )}
        <p id="transfer-reference-count" className="transfer__hint">
          Optional. {descriptionLength(values.description)}/{TRANSFER_DESCRIPTION_MAX_LENGTH}{' '}
          characters.
        </p>
      </div>

      {/* No API saves payees yet (specs/transfer-ui.md), so this is shown but never works. */}
      <div className="transfer__checkbox">
        <input
          id="transfer-save-payee"
          type="checkbox"
          disabled
          aria-describedby="transfer-save-payee-note"
        />
        <label htmlFor="transfer-save-payee">Save as payee</label>
        <span id="transfer-save-payee-note" className="transfer__hint">
          Saving payees is not available yet.
        </span>
      </div>

      <div className="transfer__actions">
        <button
          type="submit"
          className="transfer__button transfer__button--primary"
          disabled={submitError?.isUncertain === true}
        >
          Review transfer
        </button>
        <Link to={ROUTES.overview} className="transfer__button">
          Cancel
        </Link>
      </div>
    </form>
  );
}
