// The tickets.id column is a PostgreSQL INTEGER.
export const MAX_TICKET_ID = 2_147_483_647;

export const DEFAULT_TRANSACTION_PAGE = 1;
export const TRANSACTION_PAGE_SIZE = 9;

// The statements.id column is a PostgreSQL INTEGER.
export const MAX_STATEMENT_ID = 2_147_483_647;
export const STATEMENTS_CACHE_CONTROL = 'private, no-store';
export const STATEMENT_PDF_BASENAME = /^[A-Za-z0-9_-]+\.pdf$/;
export const STATEMENT_MONTH = /^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-01 AD$/;

export const PROFILE_CACHE_CONTROL = 'private, no-store';
export const PROFILE_FIELD_LIMITS = { displayName: 100, email: 254, phone: 32, address: 500 };
// Surrogate pairs are valid; a lone surrogate cannot round-trip through PostgreSQL text.
export const PROFILE_INVALID_CHARACTERS = /[\p{Cc}\p{Cs}]/u;
export const PROFILE_LINE_SEPARATOR = /[\u2028\u2029]/u;
export const PROFILE_HOSTNAME_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
export const PROFILE_PHONE = /^(?=.*[0-9])\+?[0-9 .()-]+$/;

export const NEW_PASSWORD_MIN_CODE_POINTS = 4;
export const NEW_PASSWORD_MAX_UTF8_BYTES = 72;
export const PASSWORD_BCRYPT_COST = 10;
export const INVALID_PASSWORD_CHANGE = 'Invalid password change';
export const INCORRECT_CURRENT_PASSWORD = 'Current password is incorrect';
