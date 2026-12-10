// Page paths, so links and routes always match. Each slice adds its own pages.
// The signed-in paths are the ones agreed in specs/app-shell.md.
export const ROUTES = {
  home: '/',
  login: '/login',
  overview: '/overview',
  transfer: '/transfer',
  transactions: '/transactions',
  support: '/support',
  profile: '/profile',
};

// API paths the client calls, passed to api(). Each slice adds its own endpoints.
export const API = {
  me: '/auth/me',
  logout: '/auth/logout',
  accounts: '/accounts',
  transactions: '/transactions',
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
