export type TransactionFilters = {
  q: string;
  from: string;
  to: string;
  type: '' | 'in' | 'out';
};

export type Transaction = {
  id: number;
  accountId: number;
  ref: string;
  description: string;
  category: string | null;
  amountCents: number;
  balanceAfterCents: number;
  createdAt: string;
};

export type TransactionPage = {
  items: Transaction[];
  page: number;
  pageSize: number;
  total: number;
};
