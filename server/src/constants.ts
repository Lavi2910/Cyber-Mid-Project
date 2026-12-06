// The tickets.id column is a PostgreSQL INTEGER.
export const MAX_TICKET_ID = 2_147_483_647;
export const TICKET_REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
