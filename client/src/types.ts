// Types shared by several features. They match the API in specs/api.md.

export type User = {
  id: number;
  username: string;
  displayName: string;
  role: 'customer' | 'admin';
};

// One bank account, as returned by GET /api/accounts (specs/dashboard.md).
export type Account = {
  id: number;
  type: string;
  numberLast4: string;
  balanceCents: number;
  dailyLimitCents: number;
};

// One Help centre article, as returned by GET /api/help (specs/home-help-search.md).
export type HelpArticle = {
  id: number;
  title: string;
  body: string;
};
