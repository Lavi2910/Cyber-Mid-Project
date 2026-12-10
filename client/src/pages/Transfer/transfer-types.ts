// A saved payee, as returned by GET /api/payees (specs/transfers-api.md).
export type Payee = {
  id: number;
  name: string;
  accountNumber: string;
};

// The 201 answer of POST /api/transfers.
export type TransferResult = {
  ref: string;
  balanceAfterCents: number;
};

export type Step = 'details' | 'review' | 'done';
