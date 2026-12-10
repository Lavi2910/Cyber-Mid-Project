# Spec: Transfers API and Payees API

- **Owner:** Adi (slice B)
- **Status:** Draft
- **Jira:** CMP-11

> **Review note (2026-12-10):** Adi (spec owner) authorized writing this spec and building CMP-11 right away, in one PR, the same way as CMP-8 and CMP-10. The status stays **Draft** until the team approves it. The choices marked "Decision" below are not in the shared contracts and need team review.

## Goal

A signed-in customer can list their saved payees and send money from one of their own accounts to any account number: another Bastion account (internal) or another bank (external). A transfer either fully happens or leaves nothing changed.

## Out of scope

- The Transfer money page (CMP-12). This spec is the API only.
- Adding, editing or deleting payees ("Save as payee" in the design). `GET /api/payees` only lists them.
- Scheduled or future-dated transfers. Every transfer happens now.
- A real connection to other banks. An external transfer is only the debit row.
- Fees, currency conversion and overdraft. Nothing is charged, all amounts are USD cents.
- Schema or seed changes. CMP-11 uses `accounts`, `payees` and `transactions` from CMP-9 as they are on `main`.
- Returning "used today" for the design's Daily limit card. CMP-12 added it as `dailyUsedCents` on `GET /api/accounts` (see Open questions).

## API

Both endpoints are under `/api`, use `requireAuth`, and follow `specs/shared-contracts.md`: success is `{ data }`, errors are `{ error: "Short message" }`. The user is always `authenticatedUser(req)` on the server. No request field, query parameter or header can choose the user.

### `GET /api/payees`

- `200 { data: [{ id, name, accountNumber }] }`: only the caller's saved payees, ordered by `id`. Other columns (`user_id`) are not returned.
- A user with no payees gets `200 { data: [] }`.
- `401 { error: "Not logged in" }` without a session. Query parameters are ignored.

### `POST /api/transfers`

Request body (JSON):

| Field             | Type   | Rule                                                                                                                                                                                         |
| ----------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromAccountId`   | number | Required. A whole number from 1 to 2147483647 (the `accounts.id` column is `INTEGER`). Strings like `"1"` are rejected.                                                                      |
| `toAccountNumber` | string | Required. After trimming spaces at the ends: `BBB-NNNNNN`, a 3-digit bank code, a hyphen and 6 digits, e.g. `099-100317`.                                                                    |
| `amountCents`     | number | Required. A whole number of cents, at least 1, no larger than `Number.MAX_SAFE_INTEGER`. No fractions, strings or `1e2`-style values that are not integers.                                  |
| `description`     | string | Optional. If present it must be a string (`null` is rejected). Trimmed. At most 140 characters, no control characters. Missing, empty or only spaces means `"Transfer"`. Shown on both rows. |

Success: `201 { data: { ref, balanceAfterCents } }`. `ref` is the transfer reference, `balanceAfterCents` the source account's new balance (a JSON number).

Errors:

| Status | `error`                                           | When                                                                                                                                                                                                         |
| ------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 401    | `Not logged in`                                   | No signed-in user.                                                                                                                                                                                           |
| 400    | `Invalid JSON`                                    | The body is not valid JSON, or is a bare string, number or `null` (the shared parser).                                                                                                                       |
| 400    | `Invalid transfer`                                | The body is a JSON array instead of an object.                                                                                                                                                               |
| 400    | `Invalid source account`                          | `fromAccountId` is missing or not a whole number in range.                                                                                                                                                   |
| 400    | `Invalid account number`                          | `toAccountNumber` is missing, not a string, or not `BBB-NNNNNN`.                                                                                                                                             |
| 400    | `Amount must be a positive whole number of cents` | `amountCents` breaks its rule, including `0`, negatives and fractions.                                                                                                                                       |
| 400    | `Invalid description`                             | `description` is present but not a string (including `null`), is longer than 140 characters or has control characters.                                                                                       |
| 404    | `Account not found`                               | `fromAccountId` does not exist or belongs to someone else. Both look the same.                                                                                                                               |
| 400    | `Cannot transfer to the same account`             | `toAccountNumber` is the source account's own number.                                                                                                                                                        |
| 400    | `Account not found`                               | The bank code is ours (`099`) and no account has that number.                                                                                                                                                |
| 400    | `Insufficient funds`                              | The balance after the transfer would be below 0.                                                                                                                                                             |
| 400    | `Daily limit exceeded`                            | The source account's money out today plus this amount is more than its `daily_limit_cents`.                                                                                                                  |
| 500    | `Something went wrong`                            | Anything unexpected, including a source or destination balance after the transfer that is outside the JavaScript safe integer range. The database transaction is rolled back. No SQL or stack trace is sent. |

The checks run in the order of this table, so a request with several problems gets the first matching error. The one exception is `Invalid JSON`: the shared JSON parser runs before every route, so it comes even before `401`. A caller learns nothing about other users' accounts: someone else's source account is the same `404` as a missing one, and a missing internal destination only says `Account not found`.

## Rules

### Internal and external transfers

- Our bank code is `099` (`BANK_CODE` in `server/src/constants.ts`).
- **Internal** (`099-…`): the destination must exist in `accounts`; it may belong to the caller or to another customer. The source is debited, the destination credited, and two `transactions` rows are written: `-amount` on the source and `+amount` on the destination.
- **External** (any other bank code): only the source is debited, and only the debit row is written. Nothing else happens.

Both rows of one transfer share `ref`, `description`, category `Transfer` and the same `created_at`. `created_at` is set explicitly from one database time read after the account locks are held (see below), not from the column default. Each row's `balance_after_cents` is its own account's balance right after the transfer.

### Daily limit

- Per source account, using that account's `daily_limit_cents`.
- **Decision:** "today" is the current calendar day in UTC, the same day boundary the Transactions API (CMP-13) uses for its date filters. It is bounded on both sides: `created_at >= start of the UTC day` and `created_at < start of the UTC day + 24 hours`, so rows dated later (for example tomorrow) never count.
- The day is taken from the same time that becomes the new rows' `created_at`: `clock_timestamp()`, read once after the locks are held. `now()` would be the time the transaction began, which can be before a wait for the locks; reading the time after the wait means a transfer that waited past UTC midnight checks the new day's limit and is recorded on the new day.
- **Decision:** money out today is the sum of all negative `transactions` rows of the source account with `created_at` today, of any category. In this app transfers are the only way money leaves an account at runtime, and counting every debit is the stricter choice. Incoming money does not give back limit.
- The transfer is allowed when `money out today + amountCents ≤ daily_limit_cents`. Exactly reaching the limit is allowed.

### Balance

- **Decision:** no overdraft for any account type. The balance after the transfer must be 0 or more. A credit card account with a negative balance therefore cannot send money.

### Database transaction and locking

All writes of one transfer run on one connection inside `BEGIN … COMMIT`; any error runs `ROLLBACK`, so a failed transfer changes no balance and writes no row.

1. If the destination is internal, find its account id by number (no lock: account numbers never change).
2. Lock the rows with one `SELECT … FOR UPDATE` that returns the caller's own source account and the destination, `ORDER BY id`. Every transfer locks accounts in ascending id order, so two transfers in opposite directions cannot deadlock.
3. With the locks held, read the current time once (`clock_timestamp()`), then check the source belongs to the caller (else `404`), the same-account rule, that the internal destination exists, the balance and the daily limit (for the UTC day of that time). The locks make a second transfer from the same account wait, and when it continues it sees the first one's committed balance and rows, so concurrent requests cannot overspend or pass the daily limit.
4. Update the balances in SQL (`balance_cents - $amount`, `balance_cents + $amount` on `BIGINT`) and insert the rows using the balances the updates return and the time from step 3 as `created_at`.
5. `COMMIT`. The checks happen before any write, so a rejected transfer has nothing to undo.

Money is never a JS float: amounts are validated as safe integers, the arithmetic runs on PostgreSQL `BIGINT`, and values read back from `BIGINT` are turned into numbers only after checking they are safe integers. Both new balances are checked, the source's and (for an internal transfer) the destination's, inside the database transaction. If either is outside `Number.MIN_SAFE_INTEGER … Number.MAX_SAFE_INTEGER`, the whole transfer is rolled back and the caller gets `500`. Reaching exactly `Number.MAX_SAFE_INTEGER` is allowed.

### Reference

- **Decision:** `TX-` followed by a random version 4 UUID from Node's `crypto.randomUUID()`, e.g. `TX-3b241101-e2bb-4255-8caf-4136c566a962`. It cannot be guessed from the previous one, and with 122 random bits a clash is negligibly unlikely. This needs no schema change (`ref` is `TEXT`). Uniqueness is **not** enforced by the database: the column has no unique constraint, and this spec does not add one. A clash would only make two transfers share a label.

### Audit

- After `COMMIT`, call the shared `audit(userId, 'transfer.created')`. It is never called for a rejected or failed transfer.
- `audit()` never throws (shared contract), so an audit problem cannot undo or fail a committed transfer.

## Database

No changes and no new migration. Reads `payees` (`id`, `user_id`, `name`, `account_number`). Reads and writes `accounts` (`balance_cents`) and `transactions` (new rows).

## Server

- `server/src/modules/payees/`: `payees-routes.ts`, `payees-controller.ts`, `payees-service.ts`, `payees.test.ts`.
- `server/src/modules/transfers/`: `transfers-routes.ts`, `transfers-controller.ts` (body checks), `transfers-service.ts` (locking, checks, writes), `transfers.test.ts`.
- `server/src/constants.ts`: `BANK_CODE`, `MAX_ACCOUNT_ID`, `TRANSFER_DESCRIPTION_MAX_LENGTH`, `DEFAULT_TRANSFER_DESCRIPTION`, `TRANSFER_CATEGORY`.
- `server/src/lib/db.ts`: an `inTransaction` helper (one connection, `BEGIN`/`COMMIT`/`ROLLBACK`) other modules can reuse.
- `server/src/lib/daily-limit.ts` (moved there by CMP-12, behavior unchanged): `currentTime()` (`clock_timestamp()`) and `sentOnDayCents()`, the daily limit's "money out on this UTC day" query. `GET /api/accounts` uses the same function for `dailyUsedCents`, so the page and the limit check never disagree.
- `server/src/app.ts`: `/api/payees` and `/api/transfers`.
- Tests use a separate schema in a real PostgreSQL database, like `tickets.test.ts`.

## UI

None (CMP-12).

## Acceptance criteria

Payees:

- [ ] Without a user: `401 { error: "Not logged in" }`.
- [ ] Dana gets exactly her 3 payees (Yoav Levi `099-100317`, Maya Cohen `099-100512`, City Electric Co. `010-109001`) with only `id`, `name`, `accountNumber`.
- [ ] Yoav, who has none, gets `[]`; he never sees Dana's payees.
- [ ] `?userId=` and user-id headers do not change the result.

Transfers, validation:

- [ ] Without a user: `401`, and nothing changes.
- [ ] Each invalid field gets its `400` from the table: missing fields, wrong types, bad account numbers, `0`, negative, fractional and unsafe amounts, bad descriptions, a non-object body.
- [ ] Another user's or a missing source account: `404`.
- [ ] Same account, unknown internal destination, insufficient funds, daily limit exceeded: `400` with the messages above.
- [ ] Exactly reaching the daily limit succeeds; one cent more fails.
- [ ] The daily limit counts debits from the first instant of the UTC day, and not debits from before it or from the next UTC day onward.
- [ ] An explicit `description: null` gets `400 Invalid description`; a missing, empty or blank description becomes `Transfer`.
- [ ] No rejected request changes a balance, writes a row or emits `transfer.created`.

Transfers, success:

- [ ] Between two of the caller's accounts, and to another customer: `201`, the source goes down and the destination up by the amount, two rows (`-amount`, `+amount`) share one `ref`, and each row's `balance_after_cents` equals its account's new balance.
- [ ] External: `201`, only the source changes, one debit row.
- [ ] `balanceAfterCents` in the response equals the source's new balance.
- [ ] `ref` is `TX-` plus a UUID, and refs differ between transfers.
- [ ] `transfer.created` is audited once per successful transfer, with the caller's id.

Atomicity and concurrency:

- [ ] If a write fails part-way (e.g. the credit row), everything is rolled back: no balance change, no rows, no audit event, `500` without details.
- [ ] Concurrent transfers from one account cannot overspend it or pass its daily limit.
- [ ] Concurrent transfers in opposite directions between two accounts all finish (no deadlock) and the total of the two balances is unchanged.
- [ ] A transfer that waited for a lock gets a `created_at` (shared by both rows) from after the wait, not from when its transaction began.
- [ ] If the source or destination balance after the transfer is outside the safe integer range, everything is rolled back: `500`, no balance change, no rows, no audit.

General:

- [ ] All SQL is parameterized. No migration or seed changes. No new library.
- [ ] Root `lint` and `format:check`, server `lint`, `typecheck` and `test` pass.

## Test scenarios

Automated in `payees.test.ts` and `transfers.test.ts` (real PostgreSQL, separate schema, the CMP-9 migration and seed plus test-only accounts):

1. Payees: no user, Dana, Yoav (empty), isolation, ignored `?userId=` and headers, exact keys.
2. Validation table, one case per row and type, each also checking nothing changed.
3. 404 for another user's account and for a missing id; same account; unknown `099-` destination; insufficient funds (including the credit card); daily limit with a debit at the first instant of today, earlier debits today, a debit one second before today, a debit at the first instant of tomorrow and a credit today; the exact boundary.
4. Internal to own account, internal to another customer, external: balances, rows, signs, shared `ref`, `balance_after_cents`, response, audit.
5. A forced failure on the credit row (a test-only constraint): full rollback, `500`, no audit. Balances past `Number.MAX_SAFE_INTEGER` on the destination (credit) and on the source (debit, internal and external): full rollback, `500`, no audit; exactly reaching it succeeds.
6. Description defaults: missing, `""` and `"   "` all store `Transfer`; `null` is in the validation table.
7. Timestamps: a transfer queued behind a held lock for 1 second; both rows share one `created_at`, no earlier than the moment the lock was released.
8. Concurrency: many simultaneous transfers queued behind a held lock, against a small balance and against a small daily limit; opposite-direction transfers between two accounts.

## Open questions

1. ~~**Daily limit card (CMP-12):** the design shows "$1,450 used today". No endpoint returns money out today.~~ Resolved in CMP-12: `GET /api/accounts` returns `dailyUsedCents`, computed by the same function as the limit check (`specs/transfer-ui.md`). The field still needs team review.
2. **Account number entry (CMP-12):** the design's field shows `100317` without the bank code. This API requires the full `BBB-NNNNNN`; CMP-12 can add `099-` when the user types 6 digits.
3. **Locked users:** a locked customer (Omer) can still be the destination, and can send money if signed in. Blocking locked users is slice A's login rule; if the team wants transfers to check it too, it is a small follow-up.
4. **Decisions above** (UTC day, every debit counts, no overdraft, default description, 140-character limit, reference format) need team review.
