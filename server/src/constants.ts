// The tickets.id column is a PostgreSQL INTEGER.
export const MAX_TICKET_ID = 2_147_483_647;

// Transfers (specs/transfers-api.md).
// Our bank code: an account number starting with it must exist in our accounts table.
export const BANK_CODE = '099';
// The accounts.id column is a PostgreSQL INTEGER.
export const MAX_ACCOUNT_ID = 2_147_483_647;
export const TRANSFER_DESCRIPTION_MAX_LENGTH = 140;
export const DEFAULT_TRANSFER_DESCRIPTION = 'Transfer';
export const TRANSFER_CATEGORY = 'Transfer';
