# Spec: Transfers API and Payees API

- **Owner:** Adi (slice B)
- **Status:** Agreed
- **Jira:** CMP-11

> **Review note (2026-12-13):** First written and built on `feat/cmp-11-transfer-api` (`c15ab56`, 2026-12-10), before real login existed. This version ports it onto the current `main` (after CMP-8, CMP-10, CMP-13 with PR #25, CMP-14 and CMP-20): the endpoints and rules are unchanged, the user now comes from the real `sid` session, and the tests use real logins and a strictly isolated schema. The choices marked "Decision" below are not in the shared contracts; all of them are listed in "Implementation decisions".
>
> **Review note (2026-12-14):** On PR #29 the reviewer asked to change the status from Draft to Agreed, so the status is now **Agreed**.

## Goal

A signed-in customer can list their saved payees and send money from one of their own current accounts to another current account or another bank. Savings use the dedicated Savings API. A transfer either fully happens or leaves nothing changed.

## Out of scope

- The Transfer money page (CMP-12). This spec is the API only.
- Adding, editing or deleting payees ("Save as payee" in the design). `GET /api/payees` only lists them.
- Scheduled or future-dated transfers. Every transfer happens now.
- A real connection to other banks. An external transfer is only the debit row.
- Fees, currency conversion and overdraft. Nothing is charged, all amounts are USD cents.
- Seed changes or changes to existing migrations and transaction history.
- Returning "used today" for the design's Daily limit card ("daily used"). Not part of CMP-11: CMP-12 proposes it as `dailyUsedCents` on `GET /api/accounts` (see Open questions).
- The persistent audit log (CMP-23, Noam). CMP-11 only calls the shared `audit()`.

## API

Both endpoints are under `/api`, use `requireAuth`, and follow `specs/shared-contracts.md`: success is `{ data }`, errors are `{ error: "Short message" }`. The user is always `authenticatedUser(req)` on the server, i.e. the user of the `sid` session cookie. There is no `DEV_USER_ID` fallback. No request field, query parameter or header can choose the user.

`requireAuth` answers `401 { error: "Not logged in" }` without a cookie, for an unknown or forged `sid`, a logged-out or expired session, and for a user who was locked after logging in (the session lookup requires `users.status = 'active'`).

### `GET /api/payees`

- `200 { data: [{ id, name, accountNumber }] }`: only the caller's saved payees, ordered by `id`. Other columns (`user_id`) are not returned.
- A user with no payees gets `200 { data: [] }`.
- `401 { error: "Not logged in" }` without a valid session (see above). Query parameters and headers are ignored.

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
| 401    | `Not logged in`                                   | No valid session: missing, unknown, logged out, expired, or the user is locked.                                                                                                                              |
| 400    | `Invalid JSON`                                    | The body is not valid JSON, or is a bare string, number or `null` (the shared parser).                                                                                                                       |
| 400    | `Invalid transfer`                                | The body is a JSON array instead of an object.                                                                                                                                                               |
| 400    | `Invalid source account`                          | `fromAccountId` is missing or not a whole number in range.                                                                                                                                                   |
| 400    | `Invalid source account type`                     | The owned source is not a current account.                                                                                                                                                                   |
| 400    | `Invalid account number`                          | `toAccountNumber` is missing, not a string, or not `BBB-NNNNNN`.                                                                                                                                             |
| 400    | `Amount must be a positive whole number of cents` | `amountCents` breaks its rule, including `0`, negatives and fractions.                                                                                                                                       |
| 400    | `Invalid description`                             | `description` is present but not a string (including `null`), is longer than 140 characters or has control characters.                                                                                       |
| 404    | `Account not found`                               | `fromAccountId` does not exist or belongs to someone else. Both look the same.                                                                                                                               |
| 400    | `Cannot transfer to the same account`             | `toAccountNumber` is the source account's own number.                                                                                                                                                        |
| 400    | `Account not found`                               | The bank code is ours (`099`) and no account has that number.                                                                                                                                                |
| 400    | `Invalid destination account type`                | The internal destination is not a current account.                                                                                                                                                           |
| 400    | `Insufficient funds`                              | The balance after the transfer would be below 0.                                                                                                                                                             |
| 400    | `Daily limit exceeded`                            | The source account's money out today plus this amount is more than its `daily_limit_cents`.                                                                                                                  |
| 500    | `Something went wrong`                            | Anything unexpected, including a source or destination balance after the transfer that is outside the JavaScript safe integer range. The database transaction is rolled back. No SQL or stack trace is sent. |

The checks run in the order of this table, so a request with several problems gets the first matching error. The one exception is `Invalid JSON`: the shared JSON parser runs before every route, so it comes even before `401`. A caller learns nothing about other users' accounts: someone else's source account is the same `404` as a missing one, and a missing internal destination only says `Account not found`.

## Rules

### Internal and external transfers

- Our bank code is `099` (`BANK_CODE` in `server/src/constants.ts`).
- **Internal** (`099-…`): the destination must be a current account in `accounts`; it may belong to the caller or to another customer. Savings and credit cards use their dedicated flows. The source is debited, the destination credited, and **two** `transactions` rows are written: `-amount` on the source and `+amount` on the destination.
- **External** (any other 3-digit bank code): only the source is debited, and only **one** row, the debit, is written. There is no list of known banks and no connection to them; the money simply leaves Bastion.
- **Decision:** this follows `specs/api.md` ("Another bank code: only the debit happens").
- **Decision:** the destination account's owner may be **locked**. `users.status = 'locked'` stops that user from logging in (slice A); it is not a freeze of their bank accounts, so a locked customer's account can still receive an internal transfer. A locked user cannot send money: they cannot get a session, and a user locked after logging in gets `401`.

Both rows of one transfer share `ref`, `description`, category `Transfer` and the same `created_at`. `created_at` is set explicitly from one database time read after the account locks are held (see below), not from the column default. Each row's `balance_after_cents` is its own account's balance right after the transfer.

### Daily limit

- Per source account, using that account's `daily_limit_cents`.
- **Decision:** "today" is the current calendar day in UTC, the same day boundary the Transactions API (CMP-13) uses for its date filters. It is bounded on both sides: `created_at >= start of the UTC day` and `created_at < start of the UTC day + 24 hours`, so rows dated later (for example tomorrow) never count.
- The day is taken from the same time that becomes the new rows' `created_at`: `clock_timestamp()`, read once after the locks are held. `now()` would be the time the transaction began, which can be before a wait for the locks; reading the time after the wait means a transfer that waited past UTC midnight checks the new day's limit and is recorded on the new day.
- Count today's debits except the Savings category. Incoming money does not restore the daily limit.
- The transfer is allowed when `money out today + amountCents ≤ daily_limit_cents`. Exactly reaching the limit is allowed.

### Balance

- **Decision:** no overdraft for any account type. The balance after the transfer must be 0 or more. A credit card account with a negative balance therefore cannot send money.
- Only `current` accounts can be ordinary transfer sources. Savings and credit cards are rejected before balance and daily-limit checks.

### Database transaction and locking

All writes of one transfer run on one connection inside `BEGIN … COMMIT`; any error runs `ROLLBACK`, so a failed transfer changes neither the balances nor the reference counter and writes no history row.

1. If the destination is internal, find its account id by number (no lock: account numbers never change).
2. Lock the rows with one `SELECT … FOR UPDATE` that returns the caller's own source account and the destination, `ORDER BY id`. Every transfer locks accounts in ascending id order, so two transfers in opposite directions cannot deadlock.
3. With the locks held, read the current time once (`clock_timestamp()`), then check the source belongs to the caller (else `404`), the same-account rule, that the internal destination exists, the balance and the daily limit (for the UTC day of that time). The locks make a second transfer from the same account wait, and when it continues it sees the first one's committed balance and rows, so concurrent requests cannot overspend or pass the daily limit.
4. Allocate one reference by atomically advancing the counter, skipping references already in history.
5. Update the balances in SQL (`balance_cents - $amount`, `balance_cents + $amount` on `BIGINT`) and insert the rows using the balances the updates return and the time from step 3 as `created_at`.
6. `COMMIT`. Business-rule checks happen before any write, so a rejected transfer has nothing to undo.

Money is never a JS float: amounts are validated as safe integers, the arithmetic runs on PostgreSQL `BIGINT`, and values read back from `BIGINT` are turned into numbers only after checking they are safe integers. Both new balances are checked, the source's and (for an internal transfer) the destination's, inside the database transaction. If either is outside `Number.MIN_SAFE_INTEGER … Number.MAX_SAFE_INTEGER`, the whole transfer is rolled back and the caller gets `500`. Reaching exactly `Number.MAX_SAFE_INTEGER` is allowed.

### Description

- **Decision:** optional; trimmed; at most 140 characters (`TRANSFER_DESCRIPTION_MAX_LENGTH`), no control characters. Missing, empty or blank becomes `Transfer` (`DEFAULT_TRANSFER_DESCRIPTION`); an explicit `null` is `400`. The same text is stored on both rows.

### Reference

- **Decision (approved by Leon and Adi):** New references run from `TX-000001` through `TX-999999`, with exactly six ASCII digits. Each successful transfer consumes one available reference, shared by both rows of an internal transfer.
- The global PostgreSQL counter starts at zero and is updated inside the transfer transaction. The counter row remains locked until commit or rollback, so concurrent transfers allocate distinct references in sequence, even across different accounts. Failed transfers do not advance the counter.
- Skip any candidate already present in transaction history without rewriting existing references or IDs. If no reference remains, return `500 { error: "Something went wrong" }` and roll back; the counter never wraps or exceeds `999999`.

### Audit

- After `COMMIT`, call the shared `audit(userId, 'transfer.created')`, with the event name from the list in `specs/shared-contracts.md`. It is never called for a rejected or failed transfer.
- `audit()` persists the event in `audit_log` without changing the shared signature.
- `audit()` never throws (shared contract), so an audit problem cannot undo or fail a committed transfer.

## Database

Migration `010_transfer_reference_counter.sql` creates `transfer_reference_counters` with one row initialized to zero and a non-unique index on `transactions.ref` for collision checks. The index allows both rows of an internal transfer to share a reference. Reads `payees` (`id`, `user_id`, `name`, `account_number`). Reads and writes `accounts` (`balance_cents`) and `transactions` (new rows).

Compatible with migration `005` (`transactions.created_at` is `NOT NULL`): every row a transfer writes sets `created_at` explicitly (see Daily limit), never `NULL`.

## Integration with the merged features

- **`GET /api/accounts` (CMP-10):** reads `accounts.balance_cents`, so after a transfer it shows the new balances of the source and, for an internal transfer, the destination.
- **`GET /api/transactions` (CMP-13):** each transfer row appears for the owner of its account, newest first (its `created_at` is the transfer time), with `ref`, `description`, category `Transfer`, `amountCents` (negative on the source, positive on the destination) and `balanceAfterCents`. With `accountId` (PR #25) a row appears only under its own account. Other users never see it, and another user's `accountId` is `404`.
- **Dashboard and Transactions page (CMP-10, CMP-14):** show those rows through the two endpoints above; no change needed.
- **Transfer money page (CMP-12):** will call `GET /api/accounts` for the source list, `GET /api/payees` for saved payees and `POST /api/transfers` with the body above, and show `ref` and `balanceAfterCents` from the response. See Open questions 1 and 2 for what it still needs.

## Server

- `server/src/modules/payees/`: `payees-routes.ts`, `payees-controller.ts`, `payees-service.ts`, `payees.test.ts`.
- `server/src/modules/transfers/`: `transfers-routes.ts`, `transfers-controller.ts` (body checks), `transfers-service.ts` (locking, checks, writes), `transfers.test.ts`.
- `server/src/constants.ts`: adds `BANK_CODE`, `TRANSFER_DESCRIPTION_MAX_LENGTH`, `DEFAULT_TRANSFER_DESCRIPTION`, `TRANSFER_CATEGORY`. It reuses the existing `MAX_ACCOUNT_ID` (added by CMP-13) instead of defining it again.
- `server/src/lib/daily-limit.ts` (moved there by CMP-12, behavior unchanged): `currentTime()` (`clock_timestamp()`) and `sentOnDayCents()`, the daily limit's "money out on this UTC day" query. CMP-12's `dailyUsedCents` uses the same function, so the page and the limit check never disagree.
- `server/src/lib/db.ts`: adds an exported `inTransaction` helper (one connection, `BEGIN`/`COMMIT`/`ROLLBACK`) other modules can reuse. `tickets-service.ts` has its own private copy of the same helper; it is not changed here.
- `server/src/app.ts`: adds `/api/payees` and `/api/transfers` next to the existing routers.
- Tests run in their own schema with `search_path` set to that schema only (no fallback to `public`), as in the CMP-10 and CMP-13 tests. They apply the required migrations (including `010` for tests that send transfers), the real seeds, and reach pgcrypto's `crypt`/`gen_salt` through two wrapper functions. Every request uses a real session from `POST /api/auth/login`. At the end they check that the schema was dropped and `public` data is unchanged.

## UI

None (CMP-12).

## Acceptance criteria

Payees:

- [ ] Without a session, or with an invalid, expired or locked-out session: `401 { error: "Not logged in" }`.
- [ ] Dana gets exactly her 3 payees (Yoav Levi `099-100317`, Maya Cohen `099-100512`, City Electric Co. `010-109001`) with only `id`, `name`, `accountNumber`.
- [ ] Yoav, who has none, gets `[]`; he never sees Dana's payees.
- [ ] `?userId=` and user-id headers do not change the result.

Transfers, validation:

- [ ] Without a session, or with an invalid, expired or locked-out session: `401`, and nothing changes.
- [ ] Each invalid field gets its `400` from the table: missing fields, wrong types, bad account numbers, `0`, negative, fractional and unsafe amounts, bad descriptions, a non-object body.
- [ ] Another user's or a missing source account: `404`.
- [ ] An owned savings or credit-card source is rejected with `400 Invalid source account type`.
- [ ] An internal savings or credit-card destination is rejected with `400 Invalid destination account type`.
- [ ] Same account, unknown internal destination, insufficient funds, daily limit exceeded: `400` with the messages above.
- [ ] Exactly reaching the daily limit succeeds; one cent more fails.
- [ ] The daily limit counts debits from the first instant of the UTC day, and not debits from before it or from the next UTC day onward.
- [ ] An explicit `description: null` gets `400 Invalid description`; a missing, empty or blank description becomes `Transfer`.
- [ ] No rejected request changes a balance, writes a row or emits `transfer.created`.

Transfers, success:

- [ ] Between two of the caller's accounts, and to another customer: `201`, the source goes down and the destination up by the amount, two rows (`-amount`, `+amount`) share one `ref`, and each row's `balance_after_cents` equals its account's new balance.
- [ ] External: `201`, only the source changes, one debit row.
- [ ] `balanceAfterCents` in the response equals the source's new balance.
- [ ] New `ref` values start at `TX-000001` and increment once per successful transfer, skipping any already in history without changing old references or transaction IDs.
- [ ] `transfer.created` is audited once per successful transfer, with the caller's id.

Atomicity and concurrency:

- [ ] If a write fails part-way (e.g. the credit row), everything is rolled back: no counter or balance change, no rows, no audit event, `500` without details.
- [ ] Concurrent transfers on different accounts receive distinct, sequential references.
- [ ] `TX-999999` is the last possible reference. Exhaustion, including when that value already exists in history, returns `500` without changing the counter, balances, rows or audit log.
- [ ] Concurrent transfers from one account cannot overspend it or pass its daily limit.
- [ ] Concurrent transfers in opposite directions between two accounts all finish (no deadlock) and the total of the two balances is unchanged.
- [ ] A transfer that waited for a lock gets a `created_at` (shared by both rows) from after the wait, not from when its transaction began.
- [ ] If the source or destination balance after the transfer is outside the safe integer range, everything is rolled back: `500`, no balance change, no rows, no audit.

Integration:

- [ ] After a transfer, `GET /api/accounts` shows the new balances, and `GET /api/transactions` shows each row to its account's owner only, newest first, and under its own `accountId` only.
- [ ] Transfer rows always have `created_at` (migration `005`).

General:

- [ ] All SQL is parameterized. Migration `010` is additive; existing migrations and seeds are unchanged. No new library.
- [ ] Root `lint` and `format:check`, server `lint`, `typecheck` and `test` pass. Client tests, `lint`, `typecheck` and `build` still pass.

## Test scenarios

Automated in `payees.test.ts` and `transfers.test.ts` (real PostgreSQL, isolated schema, real logins, and a test-only customer with test-only accounts):

1. Payees: no session, an invalid, expired or locked-out session, Dana, Yoav (empty), isolation, ignored `?userId=` and headers, exact keys.
2. Validation table, one case per row and type, each also checking nothing changed.
3. 404 for another user's account and for a missing id; same account; unknown `099-` destination; insufficient funds (including the credit card); daily limit with a debit at the first instant of today, earlier debits today, a debit one second before today, a debit at the first instant of tomorrow and a credit today; the exact boundary.
4. Internal to own account, internal to another customer, external: balances, rows, signs, shared `ref`, `balance_after_cents`, response, audit.
5. A forced failure on the credit row (a test-only constraint): full rollback, `500`, no audit. Balances past `Number.MAX_SAFE_INTEGER` on the destination (credit) and on the source (debit, internal and external): full rollback, `500`, no audit; exactly reaching it succeeds.
6. Description defaults: missing, `""` and `"   "` all store `Transfer`; `null` is in the validation table.
7. Timestamps: a transfer queued behind a held lock for 1 second; both rows share one `created_at`, no earlier than the moment the lock was released.
8. Concurrency: many simultaneous transfers queued behind a held lock, against a small balance and against a small daily limit; opposite-direction transfers between two accounts.
9. Sessions: an invalid, expired or locked-out session gets `401` and changes nothing; the unlocked user's session works again.
10. Integration: after an internal transfer, `GET /api/accounts` and `GET /api/transactions` (with and without `accountId`) for both owners, nothing for a third user, `404` for another user's `accountId`, and non-null `created_at` on both rows.
11. References: increment once for an internal or external transfer, allocate consecutive values under concurrency across different accounts, reuse the next available value after rollback, skip existing references, and stop at exhaustion.

## Implementation decisions

None of these are in the shared contracts. They are implemented as described in this spec.

1. **Payees scope:** `GET /api/payees` is implemented here as backend groundwork for CMP-12. Jira lists the payees requirement under CMP-12; it is kept in the CMP-11 PR, and can move unchanged (its own module, one router line, its own test file).
2. **Internal vs external:** internal (`099-…`) writes two rows, debit and credit; external (any other bank code) writes one debit row only, with no list of known banks (see Rules).
3. **Locked destination:** a locked user's account can still receive transfers, because locking concerns logging in, not freezing the bank account (see Rules).
4. **UTC day:** the daily limit's "today" is the UTC calendar day, from `clock_timestamp()` read after the locks.
5. **Daily limit counting:** every debit of the source account on that day counts, except Savings; incoming money does not give back limit; exactly reaching the limit is allowed.
6. **No overdraft:** for every account type, including the credit card.
7. **Description:** default `Transfer`, at most 140 characters, no control characters, `null` rejected.
8. **Reference format:** `TX-` plus six digits allocated from a global transactional counter, as described under Reference.

## Open questions

1. **Daily limit card (CMP-12):** the design shows "$1,450 used today". CMP-11 does not return it. CMP-12 proposes `dailyUsedCents` on `GET /api/accounts`, computed by the same function as this spec's limit check (`specs/transfer-ui.md`); the field needs team approval.
2. **Account number entry (CMP-12):** the design's field shows `100317` without the bank code. This API requires the full `BBB-NNNNNN`; CMP-12 can add `099-` when the user types 6 digits.
3. **Shared `inTransaction`:** `lib/db.ts` now exports it; Noam may switch `tickets-service.ts` to it later. Not changed here.
