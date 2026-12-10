import { formatUsd } from '../../lib/format.ts';
import type { RecentTransaction } from './dashboard-types.ts';

// "2 Dec": day and short month, in UTC so every browser shows the same date as the server.
const shortDate = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

type RecentActivityProps = {
  transactions: RecentTransaction[];
};

// The table of recent transactions, in the order it is given (the server's order).
export function RecentActivity({ transactions }: RecentActivityProps) {
  if (transactions.length === 0) {
    return <p className="dashboard__status">No recent activity.</p>;
  }

  return (
    <div className="dashboard__table-scroll">
      <table className="dashboard__table">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Description</th>
            <th scope="col">Category</th>
            <th scope="col" className="dashboard__amount">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((transaction) => (
            <tr key={transaction.id}>
              <td>{shortDate.format(new Date(transaction.createdAt))}</td>
              <td>{transaction.description}</td>
              <td>{transaction.category ?? ''}</td>
              <td
                className={`dashboard__amount${transaction.amountCents > 0 ? ' dashboard__amount--positive' : ''}`}
              >
                {formatUsd(transaction.amountCents, true)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
