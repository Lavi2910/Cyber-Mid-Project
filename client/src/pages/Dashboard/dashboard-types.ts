// The fields of a GET /api/transactions item that Recent activity shows (specs/transactions-api.md).
export type RecentTransaction = {
  id: number;
  description: string;
  category: string | null;
  amountCents: number;
  createdAt: string;
};

// The page of results GET /api/transactions?page=1 returns.
export type TransactionsPage = {
  items: RecentTransaction[];
};
