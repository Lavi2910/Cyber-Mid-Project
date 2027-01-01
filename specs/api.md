# Spec: API endpoints (Day 0 contract)

- **Owner:** whole team (each endpoint has one owner)
- **Status:** Draft

## Goal

Every endpoint the app needs, with its request, response and who may call it, so each slice can build its screens against a fixed contract.

## Rules

- All routes are under `/api`. Request and response bodies are JSON with `camelCase` keys (the DB stays `snake_case`).
- Success: `{ "data": ... }`. Error: `{ "error": "Short message" }`. See `specs/shared-contracts.md`.
- Money is in cents (`amountCents: -4250`). Dates are ISO strings (`"2026-12-03T18:00:00Z"`).
- **Auth** column: `public` = anyone, `user` = `requireAuth`, `admin` = `requireAuth` + `requireAdmin`.
- A user only sees their own data (accounts, transactions, tickets...). Someone else's id returns `404`.
- Lists that can grow use `page` (from 1), and return `{ items, page, pageSize, total }`.

## Summary

| Method | Path                                                  | Auth   | Owner |
| ------ | ----------------------------------------------------- | ------ | ----- |
| POST   | /api/auth/signup                                      | public | A     |
| POST   | /api/auth/login                                       | public | A     |
| POST   | /api/auth/logout                                      | user   | A     |
| GET    | /api/auth/me                                          | user   | A     |
| POST   | /api/auth/forgot-password                             | public | A     |
| POST   | /api/auth/reset-password                              | public | A     |
| GET    | /api/help?q=                                          | public | A     |
| GET    | /api/accounts                                         | user   | B     |
| GET    | /api/payees                                           | user   | B     |
| POST   | /api/transfers                                        | user   | B     |
| GET    | /api/transactions?q=&from=&to=&type=&page=&accountId= | user   | C     |
| GET    | /api/statements                                       | user   | C     |
| GET    | /api/statements/:id/download                          | user   | C     |
| GET    | /api/profile                                          | user   | C     |
| PATCH  | /api/profile                                          | user   | C     |
| POST   | /api/profile/password                                 | user   | C     |
| GET    | /api/tickets                                          | user   | D     |
| POST   | /api/tickets                                          | user   | D     |
| GET    | /api/tickets/:id                                      | user   | D     |
| POST   | /api/tickets/:id/messages                             | user   | D     |
| GET    | /api/admin/users?q=                                   | admin  | D     |
| GET    | /api/admin/stats                                      | admin  | D     |
| GET    | /api/admin/tickets                                    | admin  | D     |
| GET    | /api/admin/audit                                      | admin  | D     |

## Slice A: Auth and public (Almog)

Full detail in `specs/auth-login.md` and `specs/sign-up.md`.

- `POST /api/auth/signup` body `{ username, password, displayName, email, phone }` → `201 { data: { user } }` and sets the `sid` cookie. `400` missing or bad field, `409` username is taken.
- `POST /api/auth/login` body `{ username, password, remember, portal }` (`portal` is `customer` or `admin`; the role must match) → `200 { data: { user } }` and sets the `sid` cookie. `400` missing fields, `401` wrong username or password.
- `POST /api/auth/logout` → `204`, deletes the session and clears the cookie.
- `GET /api/auth/me` → `200 { data: { user } }` or `401`.
- `POST /api/auth/forgot-password` body `{ username }` → `200 { data: { message } }`, the same for every username. See `specs/forgot-password.md`.
- `POST /api/auth/reset-password` body `{ token, newPassword }` → `204`, or `400` for a bad password or link.
- `GET /api/help?q=reset` → `200 { data: [{ id, title, body }] }`. Searches `title` and `body`; empty `q` returns all.

`user` is always `{ id, username, displayName, role }`.

## Slice B: Accounts and transfers (Adi)

- `GET /api/accounts` → `200 { data: [{ id, type, numberLast4, balanceCents, dailyLimitCents, dailyUsedCents }] }`.
  - `dailyUsedCents` (agreed in CMP-12, additive): money that left the account during the current UTC day, counted exactly like the transfer daily limit. See `specs/transfer-ui.md`.
- Dashboard "Recent activity" uses C's `GET /api/transactions?page=1` and shows the first 5 across all owned accounts. It does not send `accountId`. No extra endpoint.
- `GET /api/payees` → `200 { data: [{ id, name, accountNumber }] }`.
- `POST /api/transfers` body `{ fromAccountId, toAccountNumber, amountCents, description }`
  - `toAccountNumber` is free text typed by the user. It does not have to be a saved payee or one of the user's own accounts.
  - `201 { data: { ref, balanceAfterCents } }`
  - `400` empty or invalid account number, same account as `fromAccountId`, amount not positive, not enough balance, or over the daily limit.
  - `404` `fromAccountId` is not the user's account.
  - Account numbers look like `099-100245` (bank code + 6 digits). Our bank code is `099`.
  - Our bank code: the number must exist in `accounts` (else `400 Account not found`), and that account is credited. Another bank code: only the debit happens (money leaves the bank).
  - Debit, credit (if the target is ours) and both `transactions` rows happen in one DB transaction.

## Slice C: History and profile (Leon)

- `GET /api/transactions?q=&from=&to=&type=&page=&accountId=`
  - `q` searches `description`, `from`/`to` are dates (`2026-11-01`), `type` is `in` or `out`, `page` starts at 1, 9 per page (matches the design's "1–9").
  - Team-approved CMP-13 follow-up for CMP-14: optional `accountId` scopes the Current account view to one owned account. Omitting it preserves history across all owned accounts, including for Dashboard.
  - `accountId` accepts a single positive decimal integer (1–2,147,483,647). Empty, invalid, repeated, non-scalar and bracketed values return `400`. Foreign and nonexistent accounts both return `404 { error: "Account not found" }`. Ownership comes only from the session; missing or invalid sessions return `401`.
  - Combine filters with AND before paginating. Ownership, items and total use one PostgreSQL statement snapshot. An owned account with no matches returns `200` with empty items and total zero.
  - → `200 { data: { items: [{ id, accountId, ref, description, category, amountCents, balanceAfterCents, createdAt }], page, pageSize, total } }`.
- `GET /api/statements` → `200 { data: [{ id, accountId, month }] }`.
- `GET /api/statements/:id/download` → the PDF file (`Content-Type: application/pdf`), not JSON. `404` if not the user's.
- `GET /api/profile` → `200 { data: { username, displayName, email, phone, address } }`.
- `PATCH /api/profile` body with any of `{ displayName, email, phone, address }` → `200 { data: <profile> }`. `400` on invalid values.
- `POST /api/profile/password` body `{ currentPassword, newPassword }` → `204`. `400` new password too short, `401` current password wrong.

## Slice D: Support and admin (Noam)

- `GET /api/tickets` → `200 { data: [{ id, subject, status, updatedAt }] }` (own tickets, newest first).
- `POST /api/tickets` body `{ subject, body }` → `201 { data: { id, subject, status } }`. Creates the ticket and its first message.
- `GET /api/tickets/:id` → `200 { data: { id, subject, status, messages: [{ id, authorName, isStaff, body, createdAt }] } }`. Admins can open any ticket.
- `POST /api/tickets/:id/messages` body `{ body }` → `201 { data: <message> }`. When an admin posts, `isStaff = true`. This is also how the admin inbox replies.
  - Approved CMP-19 policy change (Noam, 2026-12-07): replies require an open ticket. An authorized customer or admin receives `409 { error: "Ticket is closed" }` for a closed ticket; no message, ticket update or reply audit event is written. Missing or inaccessible tickets still return `404`. The server checks status under a row lock in the reply transaction. See `specs/tickets-api.md` for transaction and concurrency requirements.
- `GET /api/admin/users?q=` → `200 { data: [{ id, displayName, username, role, status, balanceCents }] }` (the table columns in the design; `balanceCents` is the sum of the customer's accounts). `q` searches username, name and email.
- `GET /api/admin/stats` → `200 { data: { customers, openTickets, lockedAccounts, transfersToday } }`, matching the design's cards: Customers, Open tickets, Locked accounts, Transfers today.
- `GET /api/admin/tickets` → `200 { data: [{ id, subject, status, customerName, updatedAt }] }`.
- `GET /api/admin/audit` → `200 { data: [{ id, actorUsername, event, createdAt }] }`, up to the newest 200 entries. `actorUsername` is `null` for an anonymous event.

## Acceptance criteria

- [ ] Every endpoint in the summary exists and returns the shape above.
- [ ] Every `user` route returns `401` without a session, every `admin` route returns `403` for a customer.
- [ ] Asking for another user's account, statement or ticket returns `404`.
- [ ] All errors use `{ error }`.
