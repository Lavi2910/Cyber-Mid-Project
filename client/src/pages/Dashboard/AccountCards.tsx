import { ACCOUNT_TYPE_LABELS } from '../../constants.ts';
import { formatUsd } from '../../lib/format.ts';
import type { Account } from '../../types.ts';

type AccountCardsProps = {
  accounts: Account[];
  names: Map<number, string>;
};

// One balance card per account, in the order the API returns them.
export function AccountCards({ accounts, names }: AccountCardsProps) {
  if (accounts.length === 0) {
    return <p className="dashboard__status">No accounts yet.</p>;
  }

  return (
    <ul className="dashboard__accounts">
      {accounts.map((account) => (
        <li
          key={account.id}
          className={`dashboard__account${account.type === 'current' ? ' dashboard__account--dark' : ''}`}
        >
          <p className="dashboard__account-name">
            {names.get(account.id) ?? ACCOUNT_TYPE_LABELS[account.type] ?? account.type} ··{' '}
            {account.numberLast4}
          </p>
          <p className="dashboard__account-balance">{formatUsd(account.balanceCents)}</p>
          <p className="dashboard__account-note">
            {account.type === 'credit_card' ? 'Outstanding balance' : 'Available balance'}
          </p>
        </li>
      ))}
    </ul>
  );
}
