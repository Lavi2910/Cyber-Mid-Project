import { formatUsd } from '../../lib/format.ts';
import { formatDate } from './transactions-format.ts';
import type { Transaction } from './transactions-types.ts';

export function TransactionsTable({ items }: { items: Transaction[] }) {
  return (
    // Give keyboard users a focus target for horizontal scrolling.
    <div className="transactions-scroll" role="region" aria-label="Transactions table" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">Description</th>
            <th scope="col">Reference</th>
            <th scope="col" className="transactions-money">
              Amount
            </th>
            <th scope="col" className="transactions-money">
              Balance
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((transaction) => (
            <tr key={transaction.id}>
              <td className="transactions-date">
                <time dateTime={transaction.createdAt}>{formatDate(transaction.createdAt)}</time>
              </td>
              <td>{transaction.description}</td>
              <td className="transactions-reference">{transaction.ref}</td>
              <td
                className={
                  transaction.amountCents > 0
                    ? 'transactions-money transactions-amount transactions-positive'
                    : 'transactions-money transactions-amount'
                }
              >
                {formatUsd(transaction.amountCents, true)}
              </td>
              <td className="transactions-money transactions-balance">
                {formatUsd(transaction.balanceAfterCents)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
