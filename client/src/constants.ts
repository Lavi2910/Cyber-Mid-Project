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
  tickets: '/tickets',
  ticket: (id: number) => `/tickets/${id}`,
  ticketMessages: (id: number) => `/tickets/${id}/messages`,
};
