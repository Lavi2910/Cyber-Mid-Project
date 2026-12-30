# Spec: Transfer money page (and daily usage on the Accounts API)

- **Owner:** Adi (slice B)
- **Status:** Agreed
- **Jira:** CMP-12

> **Review note (2026-12-15):** First written and built on `feat/cmp-12-transfer-ui` (`3dab6ef`, 2026-12-10), before real login existed, then ported onto the CMP-11 branch. CMP-11 has since merged to `main` through PR #29 (`513994e`), and this version is rebased onto the current `main` (`a45a9a1`, which also includes CMP-15, CMP-21 and CMP-22). The page and its rules are unchanged; it runs with real sessions, next to the merged Transactions page (CMP-14) and Support page (CMP-20). The specification has been approved by the team and its status is **Agreed**. Every choice marked "Decision", and the agreed `dailyUsedCents` field, are listed in "Agreed decisions".

## Goal

A signed-in customer opens **Transfer money**, picks one of their current accounts, picks a saved payee or types an account number, enters an amount and an optional reference, reviews the exact transfer, confirms it, and sees the server's reference and their new balance. Savings and credit cards are not source options.

## Out of scope

- Saving a payee. No API creates payees (`GET /api/payees` only lists them; see `specs/transfers-api.md`). The design's "Save as payee" checkbox is not shown, so the page never offers or pretends to save a payee.
- Scheduled or future-dated transfers. The design's "Date" field is read-only and always today: every transfer happens now (CMP-11).
- A payee name for typed account numbers. The API has no such field; "Payee name" only shows the name of the saved payee whose number matches.
- Checking on the client that the destination is not the source. `GET /api/accounts` returns only the last 4 digits, so the server decides (`400 Cannot transfer to the same account`).
- Changes to the AppShell (CMP-8), Dashboard (CMP-10), Transactions (CMP-14) or Support (CMP-20) pages. The shared `Account` type stays as agreed in CMP-10; only the Transfer page reads `dailyUsedCents` (see Shared client pieces). The Transactions page's account check (`transactions-response.ts`, Leon) ignores extra keys, so it keeps working and is not changed.
- Login itself (slice A) and persistent audit rows (CMP-23).
- Schema, migration or seed changes. No new library.

## Dependencies

- **CMP-8 AppShell:** the page is the `ROUTES.transfer` child route of the AppShell layout. It reads nothing from the outlet context.
- **CMP-10 Accounts API:** `GET /api/accounts`, extended here with `dailyUsedCents`.
- **CMP-11 Transfers and Payees API:** `GET /api/payees` and `POST /api/transfers`, used exactly as `specs/transfers-api.md` defines them. CMP-11 is merged to `main` (PR #29), and its spec is Agreed. If CMP-11's contract changes later, this page must follow.
- **CMP-13/CMP-14 Transactions:** the "Check Transactions" link in the uncertain-outcome warning opens the real Transactions page, where a transfer shows up with its `ref`.
- **Auth (slice A):** the real `sid` session and `requireAuth`. There is no `DEV_USER_ID`. A missing, expired or locked-out session gets `401`, and the page goes to Login.

## API

### `GET /api/accounts`: additive field `dailyUsedCents` (contract change for team review)

`200 { data: [{ id, type, numberLast4, balanceCents, dailyLimitCents, dailyUsedCents }] }`. Every existing field, the order, ownership (only the caller's accounts), `401` and the safe-integer rule stay the same.

- `dailyUsedCents`: money that left the account during the current **UTC calendar day**, as a positive JSON number in cents (`0` when nothing left today).
- It is computed on the server, exactly like the CMP-11 daily limit check, by the **same server function** (`server/src/lib/daily-limit.ts`, used by both `accounts-service.ts` and `transfers-service.ts`). `currentTime()` and `sentOnDayCents()` move there from `transfers-service.ts` unchanged, except that the query now takes several account ids; the transfer behavior does not change (all CMP-11 tests pass):
  - the sum of the account's negative `transactions` rows, excluding Savings, made the same as `-SUM(amount_cents)`;
  - with `created_at >= start of the UTC day` and `created_at < start of the UTC day + 24 hours`;
  - where "now" is the database's `clock_timestamp()`.
- Incoming money does not lower it. A value that is not a safe integer is a `500`, as for the other money fields.
- Parameterized SQL (`account_id = ANY($1::int[])`), one query for all of the caller's accounts.
- **Compatibility:** the field is only added. No field is removed, renamed or changed, so existing clients (Dashboard, Transactions page) keep working. The client shows `left = max(0, limit − used)`. While usage is at or below the limit, used plus left equals the limit. When usage is above the limit (for example after the limit was lowered), left is `0` and used stays above the limit; it is shown as it is, never cut down to the limit.

The other fields are documented in `specs/dashboard.md`; `specs/api.md` is updated with the new field.

### Used as they are (CMP-11)

- `GET /api/payees` → `200 { data: [{ id, name, accountNumber }] }`.
- `POST /api/transfers` with `{ fromAccountId, toAccountNumber, amountCents, description }` → `201 { data: { ref, balanceAfterCents } }`, or `{ error }` with the statuses in `specs/transfers-api.md`. The page sends exactly these four keys.

## Database

No changes and no new migration. The daily usage query reads `transactions` (`account_id`, `amount_cents`, `created_at`).

## UI

Page `client/src/pages/Transfer/TransferPage.tsx` at `ROUTES.transfer` (`/transfer`), replacing the "coming soon" placeholder in `client/src/router.tsx`. Styles in `client/src/pages/Transfer/transfer.css`, using only `theme.css` variables. Pure form rules (amount, account number, reference) in `client/src/pages/Transfer/transfer-form.ts`, so they can be checked on their own.

### Design (page 4 of the design PDF, 1440 px)

- The page owns its `<main>` and its 40 px padding, like the Dashboard. Title "Transfer money", subtitle "Send to a saved payee or any Bastion account number."
- Two columns: the form card (left, flexible) and a 400 px side column with **Saved payees** and **Daily limit** cards, 20 px apart. Cards use `--radius-card`, `--color-surface` and `--color-border`; the Daily limit card uses `--color-primary-soft`.
- Steps at the top of the form card: "1 Details", "2 Review", "3 Done" as pills. The current one is filled with `--color-primary` and has `aria-current="step"`.
- Form rows, as in the design: **From** (full width); **To account number** | **Payee name**; **Amount (USD)** (larger, bold text) | **Date**; **Reference (shown to the payee)** (full width); buttons **Review transfer** (primary) and **Cancel**.
- **Decision:** amounts are always shown with cents (`$5,000.00`, not the design's `$5,000`), using the shared `formatUsd`.

### Loading

- Accounts (`GET /api/accounts`) and payees (`GET /api/payees`) load in parallel. Each part has its own loading and error state, so a payees error never blocks typing an account number.
- Accounts loading: "Loading your accounts…" in the form card. Error on the first load: the server's message (`role="alert"`) and a **Try again** button. No accounts: "You have no accounts to send money from." and no form. A failed **reload** never shows this error (see "Failed reload of the accounts").
- Payees loading: "Loading…". Error: the message (`role="alert"`). None: "No saved payees yet."
- A `401` from any request goes to the Login page (`<Navigate to={ROUTES.login} replace />`), the same as the Dashboard and `RequireAuth`.

### Step 1: Details

- **From:** a `<select>` of only the caller's `current` accounts in API order, each option shows its label, last 4 digits and balance. Savings and credit cards are never rendered as source options. The server enforces the same rule. The first current account is selected at first. After a reload the same account stays selected if it still exists.
- **To account number:** a text field. Accepted, after trimming:
  - a full `BBB-NNNNNN` number (any bank code), sent as typed;
  - **Decision:** exactly 6 digits, which means a Bastion account: it is normalized to `099-NNNNNN`. A hint under the field shows the exact number that will be sent, e.g. "Will be sent to 099-100317 (Bastion Bank).", and for another bank code: "Will be sent to 010-109001 (another bank). Bastion Bank cannot check this number."
  - anything else: "Enter 6 digits or a full account number like 099-100317."
- **Saved payees (side card):** one button per payee: name and "·· " plus the last 4 digits (the full number is in the button's accessible name). Clicking it puts the payee's own `accountNumber` into "To account number". The payee whose number equals the normalized field value is marked (`aria-pressed="true"`). The buttons work only on the Details step, so the reviewed transfer can never change under the user.
- **Payee name:** read-only. It is the name of the saved payee whose number equals the normalized field value, or "Not a saved payee". It is **derived** from the field, never stored, so editing the number after picking a payee can never leave a stale name.
- **Amount (USD):** a text field (`inputmode="decimal"`). Accepted after trimming: digits, optionally a `.` and 1 or 2 digits (`250`, `250.5`, `250.50`, `0.01`). Converted to cents with integer math on the digits (`BigInt`), never by multiplying a float, so `0.29` is exactly `29` and `19.99` exactly `1999`. Errors: empty → "Enter an amount."; anything else that does not match (negative, letters, `1,000`, `1e3`, three decimals) → "Enter an amount like 250 or 250.50."; zero → "The amount must be more than $0.00."; more than `Number.MAX_SAFE_INTEGER` cents → "The amount is too large."
- **Date:** read-only, today's date in the browser's time zone with "(today)", e.g. "10 Dec 2026 (today)".
- **Reference (shown to the payee):** optional, sent as `description`. Trimmed. At most 140 characters (counted like the server, by Unicode code points) → "The reference can be at most 140 characters."; control characters → "The reference cannot contain control characters." A counter shows "N/140". Empty is sent as `""`, and the server stores the default `Transfer`.
- **Review transfer:** checks all fields. Each wrong field gets `aria-invalid="true"` and its message (linked with `aria-describedby`), and focus moves to the first wrong field. When all are valid, the values are frozen into a draft and the page goes to Review.
- **Cancel:** a link back to Overview.

### Daily limit card

For the selected account, from real server data:

- "You can send up to $5,000.00 per day. $1,450.00 used today." (`dailyLimitCents`, `dailyUsedCents`).
- "$3,550.00 left today." = `max(0, limit − used)`.
- A bar showing `used / limit`, clamped to 0–100 %. It is decorative (`aria-hidden`), the text says the same.
- A limit of `0`: "This account cannot send money (daily limit $0.00)." and an empty bar. Used more than the limit (for example after the limit was lowered): the real usage is still shown, e.g. "$50.00 used today." on a $10.00 limit, with "$0.00 left today." and a full bar. Never `NaN`, `Infinity` or a negative "left".
- It updates when another account is selected and after every transfer attempt (the accounts are reloaded). If that reload fails, the card adds "These amounts may be out of date." (see "Failed reload of the accounts").

### Step 2: Review

- A summary of the frozen draft: From (label, ·· last 4), To (the exact normalized account number, and the payee name or "Not a saved payee", and "Bastion Bank" or "Another bank"), Amount, Reference (or "Transfer (default)"), Date.
- **Confirm transfer** sends `POST /api/transfers` with **exactly** the draft's values: `fromAccountId`, the normalized `toAccountNumber`, `amountCents`, the trimmed `description`. The request body is built from the same draft object the summary shows.
- While waiting: both buttons are disabled, the confirm button says "Sending…", and the summary has `aria-busy="true"`. A second click or Enter cannot start a second request (a ref flag as well as `disabled`).
- **Edit** goes back to Details with every value kept.
- A money transfer request is **never retried automatically**.

### Step 3: Done (success)

- "Transfer sent" (`role="status"`), the server's `ref`, and "New balance" from `balanceAfterCents`. Also the amount and destination that were sent.
- The accounts are reloaded, so the From balances and the Daily limit card show the server's new values. If that reload fails, Done, the `ref` and the new balance stay on screen (see "Failed reload of the accounts").
- **Make another transfer** clears destination, amount and reference (keeps the source account) and goes back to Details. **Back to Overview** is a link to the Dashboard. Nothing is sent again by reloading or going back: the request is only ever sent by the Confirm button.

### Errors from `POST /api/transfers`

The page goes back to Details, keeps every value, reloads the accounts, and shows a message at the top of the form (`role="alert"`):

- `400` and `404`: the server's own message, e.g. "Insufficient funds", "Daily limit exceeded", "Account not found", "Cannot transfer to the same account", "Invalid account number".
- `401`: the Login page, as above.
- **Decision:** no response at all (network error, status `0`) or a `5xx`: the message, plus "We could not confirm whether this transfer went through. Check Transactions before you try again." with a link to Transactions. A `500` from CMP-11 means the transfer was rolled back, but a failure between the server and the browser cannot be told apart from one before the commit, so the page always warns.

### Transfer response validation

- A transfer is confirmed only after HTTP 201 with a valid response body.
- The reference must be `TX-` followed by exactly six ASCII digits, from `TX-000001` to `TX-999999`. UUID references are not valid in new transfer responses; stored history is unchanged.
- balanceAfterCents must be a non-negative safe integer.
- Unexpected success statuses, missing data and malformed
  responses are treated as uncertain outcomes.
- While the outcome is uncertain, the current form cannot
  be submitted again. The user must check Transactions
  before initiating another transfer.
- Account refresh requests never resend a transfer.
- No transfer request is retried automatically.

### Failed reload of the accounts

After a transfer attempt the page reloads `GET /api/accounts`. When the server is down this reload fails too, and it must not hide what happened to the transfer.

- **Decision:** a failed reload keeps the accounts that were already loaded and shows the step it was on: Done with the `ref` and the new balance, or Details with the message and, for an uncertain outcome, the "check Transactions" warning and its link. Every form value is kept.
- The old values are never shown as current. Above the step, the form card shows "We could not refresh your accounts. The balances and daily limit shown may be out of date." (`role="status"`) with a **Refresh balances** button, and the Daily limit card adds "These amounts may be out of date."
- **Refresh balances** only reloads `GET /api/accounts`. It never sends a transfer. When the reload succeeds, both notes go away and the new values are shown; when it fails, the notes stay. While any accounts request is running, the button is disabled and says "Refreshing…", so repeated clicks send one request.
- **Decision:** only the newest accounts request may change the page. Answers can arrive out of order, so an older answer, success or error, is ignored: it never overwrites newer balances and never adds or removes the out-of-date notes. The reload after a transfer is sent after the transfer's answer, so a refresh sent before the transfer can never overwrite the balances loaded after it. (`transfer-accounts.ts`: `accountsLoaded`, `accountsLoadFailed`, `createRequestCounter`.)
- A `401` on the reload goes to Login, as above. Only a failed **first** load shows the accounts error and **Try again**.

### Accessibility

- Every field has a `<label>`; hints and errors are linked with `aria-describedby`.
- Keyboard order follows the screen: steps, From, To, Amount, Reference, buttons, then the side column. Every interactive element has a visible `:focus-visible` ring.
- Messages use `role="alert"` (errors) or `role="status"` (loading, success). After moving to Review, Done or back to Details with an error, focus moves to that step's heading or message, so screen reader users hear the change.

### Responsive layout

- At 1440 px it matches the design. Below 1200 px the side column moves under the form. Below 800 px the two-field rows become one column and the page padding shrinks, like the Dashboard. Below 600 px paddings and font sizes shrink further.
- The AppShell sidebar is always 240 px (CMP-8 has no mobile layout), so a 375 px window leaves about 135 px for the page. The page still fits without sideways scrolling there, but it is cramped; a mobile AppShell is out of scope.
- Long references, refs and large balances wrap (`overflow-wrap: anywhere`); the page itself never scrolls sideways.

### Shared client pieces

- `client/src/pages/Transfer/transfer-types.ts`: `TransferAccount` = the shared `Account` plus `dailyUsedCents`. The shared `Account` in `client/src/types.ts` is unchanged, so the agreed field stays inside CMP-12 and other pages' account checks still describe exactly what they verify.
- `client/src/constants.ts`: `API.payees` (`/payees`), `API.transfers` (`/transfers`), `BANK_CODE` (`'099'`), `TRANSFER_DESCRIPTION_MAX_LENGTH` (`140`).
- `formatUsd` from `client/src/lib/format.ts`, the `api` helper from `client/src/lib/api.ts`.

## Acceptance criteria

Accounts API:

- [ ] Every account in `GET /api/accounts` has `dailyUsedCents`, a JSON number; the other 5 fields are unchanged.
- [ ] It is the sum of today's (UTC) debits of that account only. Credits do not lower it. Debits before the start of today and from the next UTC day on are not counted; a debit at the first instant of today is.
- [ ] Ownership is unchanged: only the caller's accounts.
- [ ] After a transfer, it equals the amount the transfer API counts for the daily limit (one shared function).

Transfer page:

- [ ] `/transfer` shows the page inside the AppShell, with "Transfer money" as the active link, and its own `<main>`.
- [ ] From lists only the caller's current accounts with last 4 digits and balance. Savings and credit cards are absent. Changing it updates the Daily limit card.
- [ ] Clicking a saved payee fills its real account number and shows its name; editing the number clears the name.
- [ ] `100317` is shown and sent as `099-100317`; `010-109001` is sent as is and marked as another bank; bad numbers get a message and nothing is sent.
- [ ] Amounts become exact cents (`0.29` → 29, `19.99` → 1999, `4812.20` → 481220); empty, zero, negative, malformed, three-decimal and unsafe amounts are refused with a message.
- [ ] A reference over 140 characters or with control characters is refused; an empty one becomes `Transfer`.
- [ ] Review shows exactly the values that are then sent.
- [ ] A successful internal and external transfer show the real `ref` and new balance, and the balances and daily usage update.
- [ ] Insufficient funds, daily limit exceeded, an unknown `099-` number and the same account show the server's message and keep the form values.
- [ ] While sending, the confirm button is disabled and a double click sends one request. Nothing is retried.
- [ ] A network error or `5xx` shows the "check Transactions" warning. A `401` goes to Login.
- [ ] If the accounts reload after a transfer attempt fails (for example, the server is down), the warning and its link, or Done with the `ref`, stay on screen with the form values, and the balances and daily limit are marked as possibly out of date.
- [ ] **Refresh balances** sends only `GET /api/accounts`, never a transfer, and removes the out-of-date notes once it succeeds. A failed first load still shows the error and **Try again**.
- [ ] Only the newest accounts request changes the page: a slow refresh sent before a transfer never overwrites the balances loaded after it, and an older success never clears the notes of a newer failed reload. While a request runs, Refresh balances is disabled and says "Refreshing…".
- [ ] Loading, error and empty states for accounts and payees; never a blank screen.
- [ ] There is no Save as payee checkbox, and nothing is sent to save a payee.
- [ ] Daily limit: a 0 limit and usage over the limit display correctly.
- [ ] Keyboard only: every step can be completed with Tab, Enter and Space, with a visible focus ring.
- [ ] No horizontal page scroll at 1440, 1200, 1024, 800 and 375 px wide.
- [ ] Dashboard and AppShell still pass their checks.
- [ ] Only HTTP 201 with a valid transfer response opens Done.
- [ ] Unexpected 2xx responses show an uncertain-outcome warning.
- [ ] Missing or malformed response data never opens Done.
- [ ] An uncertain outcome blocks resubmission of the current form.
- [ ] Refreshing account balances never sends another POST.

Integration (real session, real PostgreSQL):

- [ ] Only the signed-in customer's accounts can be chosen; another customer's account id as the source gets `404` and moves nothing.
- [ ] After a transfer, both accounts' balances and the source's `dailyUsedCents` are updated in `GET /api/accounts`; the receiver's usage is not.
- [ ] The transfer is on the Dashboard's Recent activity and on the Transactions page, under the right `accountId`, and never for a customer who is not part of it.
- [ ] A customer with no accounts and no payees sees the empty states.
- [ ] A session that expired before loading, or during Review, goes to Login and moves nothing.
- [ ] Root `lint` and `format:check`; server `lint`, `typecheck` and tests; client `lint`, `typecheck` and `build` pass. No new library, no migration.

## Test scenarios

- **Server (`accounts.test.ts`, real PostgreSQL, separate schema):** `dailyUsedCents` with debits at the start of today, now, one second before today and at the start of tomorrow, plus a credit today; per-account isolation; a transfer through `POST /api/transfers` raises it by exactly its amount and matches the limit check; the existing tests with the new key. All requests use real sessions. The full server suite is rerun.
- **Form rules (`client/tests/transfer-form.test.ts`, run by `npm test` in `client/`):** the amount, account number, reference, request body and daily limit card cases above.
- **Accounts state (`client/tests/transfer-accounts.test.ts`, run by `npm test` in `client/`):** a failed first load shows the error; a failed reload keeps the accounts and marks them out of date; a successful reload clears the mark; answers that arrive out of order (older success after newer success or failure, older failure after newer success) change nothing.
- **Browser (Playwright, outside the repo, real isolated stack with real logins):** account loading and selection, payee selection, manual internal and external numbers, real internal and external transfers with the new balance and usage, insufficient funds, daily limit, unknown destination, same account, validation messages, keyboard-only transfer, widths, Dashboard and AppShell regression; the transfer on the Dashboard's Recent activity and the Transactions page; `accountId` filtering and other customers' privacy; another customer's account as the source; a real customer with no accounts or payees; a session that expired before loading and one that expired during Review.
- **Browser, mocked responses (marked as such):** loading and empty states, payees error, accounts error, network error, `500`, `502`, `401`, a slow response for the double-click check, a 0 limit and usage over the limit, very large values.
- **Browser, failed reload (outside the repo):** the server container is stopped before Confirm, and stopped right after a real transfer commits; with mocked requests, a network failure on Confirm followed by a failed reload, a real transfer followed by a failed reload, a `401` on the reload, and a failed first load. Each checks the warning or Done, the out-of-date notes, that **Refresh balances** sends no transfer, and that exactly one `POST` was sent. Out-of-order answers: a slow refresh sent before a real transfer; an older successful refresh after a newer failed reload; a double click on Refresh balances while it is running.
- **Transfer response validation:** six-digit references including both range endpoints,
  missing fields, incorrect types, malformed references, UUID references and `TX-000000`,
  negative balances, fractional balances and unsafe integers.
- **Browser regression:** unexpected HTTP 200, 202 and 204,
  malformed JSON and invalid HTTP 201 bodies.
  Verify that Done is not displayed, the uncertainty warning
  is visible and the current form cannot send a second POST.

## Agreed decisions

The following CMP-12 decisions have been agreed and implemented as described.

1. **`dailyUsedCents` on `GET /api/accounts`** (contract change): an additive field, computed on the server by the same function and the same UTC day as the CMP-11 limit check. The agreed contract change is documented in `specs/api.md` and `specs/dashboard.md`.
2. **Shared daily-limit function:** `currentTime()` and `sentOnDayCents()` move from CMP-11's `transfers-service.ts` to `server/src/lib/daily-limit.ts`, so the page and the limit check can never disagree.
3. **6-digit shortcut:** 6 digits mean a Bastion account and are sent as `099-NNNNNN`. Any full `BBB-NNNNNN` number is sent as typed.
4. **Uncertain outcome:** for no response, a `5xx`, an unexpected successful HTTP status, or an invalid HTTP 201 response body, the page warns "We could not confirm whether this transfer went through" and links to Transactions. It never retries the request and blocks further submission from the current form. If the accounts reload after it also fails, the warning stays and the old balances are marked as possibly out of date.
5. **Save as payee:** not shown, because no API saves payees. Nothing is saved or sent.
6. **Money display:** always with cents (`$5,000.00`), using the shared `formatUsd`.
7. **The CMP-11 decisions** (UTC day, daily limit counting, no overdraft, 140-character reference, `TX-` reference, internal/external, locked destination) apply as listed in `specs/transfers-api.md`.

## Open questions

1. **Saving payees:** needs a `POST /api/payees` endpoint and a spec. Until then the page has no Save as payee option.
2. **Mobile layout:** the AppShell has no mobile layout (CMP-8), so at 375 px the page fits but is cramped.
