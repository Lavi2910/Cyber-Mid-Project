import type { Account } from '../../types.ts';

// An account as the Transfer page reads it from GET /api/accounts: the shared Account plus
// dailyUsedCents, the CMP-12 field that is still pending team approval (specs/transfer-ui.md).
// Kept here so the shared Account type stays the agreed CMP-10 contract.
export type TransferAccount = Account & {
  // Money that left the account today (UTC day), counted like the transfer daily limit.
  dailyUsedCents: number;
};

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
