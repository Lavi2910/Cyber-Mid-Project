// Page paths, so links and routes always match. Each slice adds its own pages.
export const ROUTES = {
  home: '/',
  login: '/login',
  signUp: '/signup',
  forgotPassword: '/forgot-password',
  resetPassword: '/reset-password',
  adminLogin: '/admin/login',
  overview: '/overview',
  transfer: '/transfer',
  savings: '/savings',
  transactions: '/transactions',
  support: '/support',
  profile: '/profile',
  admin: '/admin',
  adminSupport: '/admin/support',
  adminAudit: '/admin/audit',
};

// API paths the client calls, passed to api(). Each slice adds its own endpoints.
export const API = {
  me: '/auth/me',
  login: '/auth/login',
  signUp: '/auth/signup',
  logout: '/auth/logout',
  forgotPassword: '/auth/forgot-password',
  resetPassword: '/auth/reset-password',
  help: '/help',
  accounts: '/accounts',
  transactions: '/transactions',
  tickets: '/tickets',
  ticket: (id: number) => `/tickets/${id}`,
  ticketMessages: (id: number) => `/tickets/${id}/messages`,
  adminUsers: '/admin/users',
  adminTickets: '/admin/tickets',
  profile: '/profile',
  adminAudit: '/admin/audit',
  profilePassword: '/profile/password',
  statements: '/statements',
  statementDownload: (id: number) => `/statements/${id}/download`,
  payees: '/payees',
  transfers: '/transfers',
  savings: '/savings',
  savingsDeposit: (id: number) => `/savings/${id}/deposits`,
  savingsRedemption: (id: number) => `/savings/${id}/redemptions`,
};

// Keep in step with USERNAME_PATTERN on the server (specs/sign-up.md).
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;

export const NEW_PASSWORD_MIN_CODE_POINTS = 4;
export const NEW_PASSWORD_MAX_UTF8_BYTES = 72;
export const PASSWORD_CHANGE_ERRORS = {
  invalidChange: 'Invalid password change',
  invalidJson: 'Invalid JSON',
  incorrectCurrentPassword: 'Current password is incorrect',
  notLoggedIn: 'Not logged in',
} as const;

// Names of the account types shown on the Dashboard cards (specs/db-schema.md).
export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  current: 'Current account',
  savings: 'Savings',
  credit_card: 'Credit card',
};

// How many transactions the Dashboard's "Recent activity" shows.
export const RECENT_ACTIVITY_LIMIT = 5;

// Transactions API bounds (see specs/transactions-api.md).
export const TRANSACTIONS_PAGE_SIZE = 9;
export const MAX_POSTGRES_INTEGER = 2_147_483_647;
export const MAX_ACCOUNT_ID = MAX_POSTGRES_INTEGER;
export const FIRST_TRANSACTION_PAGE = 1;
export const MIN_TRANSACTION_DATE = '0001-01-01';
export const MAX_TRANSACTION_DATE = '9999-12-31';

// The greeting switches from "morning" to "afternoon" to "evening" at these local hours.
export const AFTERNOON_START_HOUR = 12;
export const EVENING_START_HOUR = 18;

export const ADMIN_SEARCH_DELAY_MS = 250;

// Our bank's code: account numbers starting with "099-" are Bastion accounts (specs/db-schema.md).
export const BANK_CODE = '099';

// The longest transfer reference (description) the Transfers API accepts (specs/transfers-api.md).
export const TRANSFER_DESCRIPTION_MAX_LENGTH = 140;

// Keep the editor's validation aligned with the Profile controller.
export const PROFILE_FIELD_LIMITS = { displayName: 100, email: 254, phone: 32, address: 500 };
export const PROFILE_INVALID_CHARACTERS = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
export const PROFILE_HOSTNAME_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
export const PROFILE_PHONE = /^(?=.*[0-9])\+?[0-9 .()-]+$/;
