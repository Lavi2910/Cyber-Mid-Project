// Account, ticket and statement IDs are PostgreSQL INTEGERs.
const MAX_POSTGRES_INTEGER = 2_147_483_647;
export const MAX_TICKET_ID = MAX_POSTGRES_INTEGER;
export const MAX_ACCOUNT_ID = MAX_POSTGRES_INTEGER;
export const MAX_STATEMENT_ID = MAX_POSTGRES_INTEGER;
export const STATEMENTS_CACHE_CONTROL = 'private, no-store';
export const STATEMENT_PDF_BASENAME = /^[A-Za-z0-9_-]+\.pdf$/;
export const STATEMENT_MONTH = /^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-01 AD$/;

// Transfers (specs/transfers-api.md).
// Our bank code: an account number starting with it must exist in our accounts table.
export const BANK_CODE = '099';
export const TRANSFER_DESCRIPTION_MAX_LENGTH = 140;
export const DEFAULT_TRANSFER_DESCRIPTION = 'Transfer';
export const TRANSFER_CATEGORY = 'Transfer';
export const SAVINGS_CATEGORY = 'Savings';
export const SAVINGS_NAME_MAX_CODE_POINTS = 60;
export const EARLY_REDEMPTION_PERCENT = 5;
export const TRANSFER_REF_PREFIX = 'TX-';
export const TRANSFER_REF_DIGITS = 6;
export const MAX_TRANSFER_REF_NUMBER = 999_999;

export const DEFAULT_TRANSACTION_PAGE = 1;
export const TRANSACTION_PAGE_SIZE = 9;
// Login session cookie. The value is the sessions.id token.
export const SESSION_COOKIE_NAME = 'sid';
// 32 random bytes = 64 hex characters, far too many to guess.
export const SESSION_ID_BYTES = 32;

// Sign up (specs/sign-up.md). Lowercase only, so nobody can pose as dana.k with "Dana.k".
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;
// Every new customer gets one empty account of this type.
export const NEW_ACCOUNT_TYPE = 'current';
export const NEW_ACCOUNT_DAILY_LIMIT_CENTS = 500_000;
export const ACCOUNT_NUMBER_DIGITS = 6;
export const ACCOUNT_LAST_DIGITS = 4;

// Password reset links (specs/forgot-password.md).
export const RESET_TOKEN_BYTES = 32;
export const RESET_TOKEN_TTL_MINUTES = 30;
// The client page that opens from the reset link.
export const RESET_PASSWORD_PATH = '/reset-password';

export const MS_PER_MINUTE = 60 * 1000;
export const MS_PER_HOUR = 60 * MS_PER_MINUTE;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

// Longest search text GET /api/help accepts (specs/home-help-search.md).
export const MAX_HELP_QUERY_LENGTH = 100;

export const PRIVATE_CACHE_CONTROL = 'private, no-store';
export const AUDIT_LOG_ENTRY_LIMIT = 200;

export const PROFILE_CACHE_CONTROL = 'private, no-store';
export const PROFILE_FIELD_LIMITS = { displayName: 100, email: 254, phone: 32, address: 500 };
// Valid surrogate pairs represent one code point; lone surrogates cannot round-trip.
export const PROFILE_INVALID_CHARACTERS = /[\p{Cc}\p{Cs}\u2028\u2029]/u;
export const PROFILE_HOSTNAME_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
export const PROFILE_PHONE = /^(?=.*[0-9])\+?[0-9 .()-]+$/;

export const PROFILE_PASSWORD_PATH = '/password';
export const NEW_PASSWORD_MIN_CODE_POINTS = 4;
export const NEW_PASSWORD_MAX_UTF8_BYTES = 72;
export const PASSWORD_BCRYPT_COST = 10;
export const INVALID_PASSWORD_CHANGE = 'Invalid password change';
export const INCORRECT_CURRENT_PASSWORD = 'Current password is incorrect';
