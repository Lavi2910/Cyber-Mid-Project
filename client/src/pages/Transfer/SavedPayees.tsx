import type { Payee } from './transfer-types.ts';

type SavedPayeesProps = {
  payees: Payee[];
  // The account number the form will send, to mark the matching payee.
  selectedAccountNumber: string | null;
  // Payees can only be picked on the Details step, so the review never changes under the user.
  disabled: boolean;
  onSelect: (payee: Payee) => void;
};

export function SavedPayees({
  payees,
  selectedAccountNumber,
  disabled,
  onSelect,
}: SavedPayeesProps) {
  if (payees.length === 0) {
    return <p className="transfer__status">No saved payees yet.</p>;
  }

  return (
    <ul className="transfer__payees">
      {payees.map((payee) => (
        <li key={payee.id}>
          <button
            type="button"
            className="transfer__payee"
            aria-pressed={payee.accountNumber === selectedAccountNumber}
            disabled={disabled}
            onClick={() => onSelect(payee)}
          >
            <span className="transfer__payee-name">{payee.name}</span>
            <span className="transfer__payee-number">
              ·· {payee.accountNumber.slice(-4)}
              <span className="transfer__visually-hidden">, account {payee.accountNumber}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
