// Page paths, so links and routes always match. Each slice adds its own pages.
export const ROUTES = {
  home: '/',
  login: '/login',
  adminLogin: '/admin/login',
  overview: '/overview',
  transfer: '/transfer',
  transactions: '/transactions',
  support: '/support',
  profile: '/profile',
  admin: '/admin',
};

// API paths the client calls, passed to api(). Each slice adds its own endpoints.
export const API = {
  me: '/auth/me',
  login: '/auth/login',
  logout: '/auth/logout',
  accounts: '/accounts',
  transactions: '/transactions',
  tickets: '/tickets',
  ticket: (id: number) => `/tickets/${id}`,
  ticketMessages: (id: number) => `/tickets/${id}/messages`,
  adminUsers: '/admin/users',
};

// Names of the account types shown on the Dashboard cards (specs/db-schema.md).
export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  current: 'Current account',
  savings: 'Savings',
  credit_card: 'Credit card',
};

// How many transactions the Dashboard's "Recent activity" shows.
export const RECENT_ACTIVITY_LIMIT = 5;

// The greeting switches from "morning" to "afternoon" to "evening" at these local hours.
export const AFTERNOON_START_HOUR = 12;
export const EVENING_START_HOUR = 18;

export const ADMIN_SEARCH_DELAY_MS = 250;
export const DISPLAY_CURRENCY = 'USD';
export const DISPLAY_LOCALE = 'en-US';
export const CENTS_PER_UNIT = 100;
export const MONEY_FRACTION_DIGITS = 2;
