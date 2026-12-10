// Types shared by several features. They match the API in specs/api.md.

export type User = {
  id: number;
  username: string;
  displayName: string;
  role: 'customer' | 'admin';
};

// One bank account, as returned by GET /api/accounts (specs/dashboard.md, specs/transfer-ui.md).
export type Account = {
  id: number;
  type: string;
  numberLast4: string;
  balanceCents: number;
  dailyLimitCents: number;
  // Money that left the account today (UTC day), counted like the transfer daily limit.
  dailyUsedCents: number;
};
