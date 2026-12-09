// Page paths, so links and routes always match. Each slice adds its own pages.
export const ROUTES = {
  home: '/',
  login: '/login',
  transactions: '/transactions',
  profile: '/profile',
};

// API paths the client calls, passed to api(). Each slice adds its own endpoints.
export const API = {
  me: '/auth/me',
  transactions: '/transactions',
  profile: '/profile',
  profilePassword: '/profile/password',
  statements: '/statements',
  statementDownload: (id: number) => `/statements/${id}/download`,
};

export const MAX_POSTGRES_INTEGER = 2_147_483_647;

// Keep the Profile editor's checks aligned with the server's profile controller.
export const PROFILE_FIELD_LIMITS = { displayName: 100, email: 254, phone: 32, address: 500 };
export const PROFILE_INVALID_CHARACTERS = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
export const PROFILE_HOSTNAME_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
export const PROFILE_PHONE = /^(?=.*[0-9])\+?[0-9 .()-]+$/;

export const NEW_PASSWORD_MIN_CODE_POINTS = 4;
export const NEW_PASSWORD_MAX_UTF8_BYTES = 72;
export const PASSWORD_CHANGE_ERRORS = {
  invalidChange: 'Invalid password change',
  invalidJson: 'Invalid JSON',
  incorrectCurrentPassword: 'Current password is incorrect',
  notLoggedIn: 'Not logged in',
};
