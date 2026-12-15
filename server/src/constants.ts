// The tickets.id column is a PostgreSQL INTEGER.
export const MAX_TICKET_ID = 2_147_483_647;
export const MAX_ACCOUNT_ID = 2_147_483_647;

// Transfers (specs/transfers-api.md).
// Our bank code: an account number starting with it must exist in our accounts table.
export const BANK_CODE = '099';
export const TRANSFER_DESCRIPTION_MAX_LENGTH = 140;
export const DEFAULT_TRANSFER_DESCRIPTION = 'Transfer';
export const TRANSFER_CATEGORY = 'Transfer';

export const DEFAULT_TRANSACTION_PAGE = 1;
export const TRANSACTION_PAGE_SIZE = 9;
// Login session cookie. The value is the sessions.id token.
export const SESSION_COOKIE_NAME = 'sid';
// 32 random bytes = 64 hex characters, far too many to guess.
export const SESSION_ID_BYTES = 32;

export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;
