// Page paths, so links and routes always match. Each slice adds its own pages.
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
};
