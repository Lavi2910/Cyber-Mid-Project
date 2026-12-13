import { API } from '../../constants.ts';
import type { TransactionFilters } from './transactions-types.ts';

export function transactionsPath(
  accountId: number,
  page: number,
  filters: TransactionFilters,
): string {
  const query = new URLSearchParams({ accountId: String(accountId), page: String(page) });
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }
  return `${API.transactions}?${query}`;
}
