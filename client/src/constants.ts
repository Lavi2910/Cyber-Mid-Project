// Page paths, so links and routes always match. Each slice adds its own pages.
export const ROUTES = {
  home: '/',
  login: '/login',
  transactions: '/transactions',
};

// API paths the client calls, passed to api(). Each slice adds its own endpoints.
export const API = {
  me: '/auth/me',
  transactions: '/transactions',
  statements: '/statements',
  statementDownload: (id: number) => `/statements/${id}/download`,
};

export const MAX_POSTGRES_INTEGER = 2_147_483_647;
