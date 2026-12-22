# Spec: Dashboard (Overview page) and accounts API

- **Owner:** Adi (slice B)
- **Status:** Agreed
- **Jira:** CMP-10

> **Review note (2026-12-13):** Agreed. The team approved CMP-10, which merged in PR #23 (`831bfd5`).
>
> **History:** CMP-10 was first proposed with the implementation on PR #19, closed so that it could be resubmitted on its own on top of the merged CMP-8 AppShell (PR #22). Adi (spec owner) authorized building it before formal team approval, the same way as CMP-8, and the spec stayed Draft until that approval.

## Goal

A signed-in customer opens Overview and sees a greeting, a balance card for each of their accounts, their 5 most recent transactions, quick links to common tasks, and a static messages widget.

## Out of scope

- Schema or seed changes made by CMP-10 itself. CMP-10 reads the tables and seed data from CMP-9 (`db/migrations/002_accounts.sql`, `db/seeds/002_accounts.sql`) as they are on `main`. The separate CMP-9 timestamp correction travels with this PR only if the team agrees (see "Transaction timestamp correction").
- "Last login" under the greeting. It is not shown for now.
- Credit card due date ("Due 15 Dec 2026"). The credit card shows "Outstanding balance" instead.
- A new transactions endpoint or any change to slice C's `GET /api/transactions`. Recent activity shows what that endpoint returns.
- Real messages. The Messages widget is static text and does not call the tickets API.
- `GET /api/accounts/:id`, account details, transfers and payees (CMP-11, CMP-12).
- The AppShell itself (CMP-8), which this page sits in.
- Separating admin and customer routes. Coordinated with Almog and intentionally unchanged here (see Coordination).

## Dependencies

| Dependency                         | State                                          | What CMP-10 uses                                                                                                                                                                                                 |
| ---------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CMP-8 AppShell (slice B)           | Merged (PR #22, `849ceaa`)                     | The AppShell layout route inside `RequireAuth`, the `ROUTES` entries and the sidebar theme variables. AppShell passes the `User` on with `<Outlet context={user} />`, read here with `useOutletContext<User>()`. |
| Auth and login (slice A)           | Merged                                         | `requireAuth` reads the `sid` session cookie; `authenticatedUser(req)` gives the signed-in user. There is no `DEV_USER_ID` fallback any more, and CMP-10 does not use one.                                       |
| CMP-9 schema and seed (slice B)    | Merged (PR #4)                                 | `accounts` and `transactions` and their seed data.                                                                                                                                                               |
| CMP-13 Transactions API (slice C)  | Merged (PR #5; optional account filter PR #25) | `GET /api/transactions?page=1`, without `accountId`, so Recent activity covers all of the user's accounts. It shows only this real data (sample rows removed in CMP-33).                                         |
| CMP-14 Transactions page (slice C) | Merged (PR #27)                                | Nothing directly. "View all", "Statements" and "Download statement" link to its `/transactions` route. It uses the same shared `formatUsd`.                                                                      |
| CMP-20 Support page (slice D)      | Merged (PR #10)                                | Nothing directly. The Messages widget links to its `/support` route.                                                                                                                                             |

## Coordination

- **Admin and customer routes (slice A, Almog):** already coordinated with Almog. The routing is **intentionally unchanged** in CMP-10: `RequireAuth` still only checks that someone is logged in, so an admin session that opens `/overview` gets the customer Dashboard with no accounts and no recent activity. The server still returns only the admin's own, empty, data. Any role-based route separation is slice A's change, not CMP-10's.
- **Support page (slice D, Noam):** already coordinated with Noam. CMP-10 does not touch `/support`, the customer Support route inside the AppShell. Since Noam's PR #10 merged, `main` has `SupportPage` inside the AppShell children, a single `support` key in `ROUTES`, both `API` sets (`accounts`/`transactions` and the ticket paths), and one copy of the `--color-primary-soft`, `--color-primary-dark` and `--color-on-primary` lines in `theme.css`.

## API

### `GET /api/accounts` (owned here)

As in `specs/api.md`.

- Auth: `user` (`requireAuth`).
- Returns only the accounts whose `user_id` is the authenticated user's id, which comes from `authenticatedUser(req).id`, i.e. from the `sid` session. The request has no user or account id input; any query string or header is ignored.
- `200 { data: [{ id, type, numberLast4, balanceCents, dailyLimitCents, dailyUsedCents }] }`, ordered by `id`. Money is a JSON number in cents.
- `dailyUsedCents` was agreed in CMP-12 for the Transfer page's Daily limit card (additive; the Dashboard does not show it). It is defined in `specs/transfer-ui.md` and computed by the same function as the transfer daily limit (`server/src/lib/daily-limit.ts`).
- A user with no accounts (for example admin) gets `200 { data: [] }`.
- `401 { error: "Not logged in" }` without a valid session: no cookie, an unknown or forged `sid`, or a session that was logged out or expired. A locked user cannot log in, so never gets a session.
- `pg` returns `BIGINT` as a string. The service turns it into a number only if it is a safe integer; otherwise it throws and the central handler returns `500 { error: "Something went wrong" }`. A rounded value is never sent.

### `GET /api/transactions?page=1` (used, owned by slice C)

As in `specs/api.md` and `specs/transactions-api.md` (CMP-13): `200 { data: { items, page, pageSize, total } }`, newest first. The Dashboard shows the first 5 of `items`, in the order the server returns them. Ownership is enforced by that endpoint. The client sends no user or account id, and no `accountId` filter (PR #25).

## Database

CMP-10 adds no migration. It reads `accounts` (`id`, `user_id`, `type`, `number_last4`, `balance_cents`, `daily_limit_cents`) with one parameterized query:

```sql
SELECT id, type, number_last4, balance_cents, daily_limit_cents
FROM accounts
WHERE user_id = $1
ORDER BY id
```

### Transaction timestamp correction (CMP-9 follow-up, pending team agreement)

Prepared from `fix/cmp-9-transaction-date` (`b9033f9`, its PR #18 was closed so that PRs go one at a time). It is **not** part of CMP-10's own behavior and goes in this PR only if the team agrees; otherwise it is removed from the PR unchanged.

- `db/migrations/005_transactions_created_at_not_null.sql`: `ALTER TABLE transactions ALTER COLUMN created_at SET NOT NULL`. The `DEFAULT now()` from `002_accounts.sql` stays.
- `specs/db-schema.md`: `created_at` is `TIMESTAMPTZ NOT NULL`, defaults to `now()`; the acceptance criteria no longer say "four" migrations.
- **Numbering:** `main` has `001`, `002`, `004`. Slice C's pending `003_history.sql` (statements only) keeps its number. `005` is the next free number. The runner applies any not-yet-applied file in name order, so `003` arriving after `005` still applies.
- **Existing data:** the migration never fills in or changes timestamps. If any row has a `NULL` `created_at`, the migration fails, is rolled back, and is not recorded, so the server (which runs migrations on start) does not start until the team decides what those rows should hold. Every seed row has a timestamp, and the running dev databases checked had none.
- **Why it travels with CMP-10:** Recent activity shows each row's date, and CMP-13 sorts by `created_at` and returns `500` if a row has none. The constraint guarantees every row the Dashboard shows has a real date.

## Server

- `server/src/modules/accounts/accounts-routes.ts`: `GET /` with `requireAuth`.
- `accounts-controller.ts`: takes the user id from `authenticatedUser(req)`, calls the service, sends `{ data }`.
- `accounts-service.ts`: the query above, maps `snake_case` to `camelCase`, checks that `BIGINT` values are safe integers.
- `accounts.test.ts`: runs in its own schema with `search_path` set to that schema only, so nothing resolves through `public` (as in CMP-13's tests). pgcrypto's `crypt` and `gen_salt` are reached through two wrapper functions in that schema. It runs the real CMP-9 migrations and seeds (`001`, `002`), logs in as the seed users through `POST /api/auth/login`, sends their `sid` cookie like a browser, and checks at the end that `public` data is unchanged.
- `server/src/app.ts`: `app.use('/api/accounts', accountsRouter)`.

## UI

Page `client/src/pages/Dashboard/DashboardPage.tsx` at `ROUTES.overview` (`/overview`), replacing CMP-8's Overview placeholder inside the AppShell. All other routes stay as they are. Styles go in `client/src/pages/Dashboard/dashboard.css`.

- **Header:** "Good morning", "Good afternoon" or "Good evening" (by the browser's local hour: before 12, before 18, otherwise), then the first word of `displayName`, e.g. "Good morning, Dana". Below it: "Customer ID <id>". The user comes from `useOutletContext<User>()`. The page makes no extra `/auth/me` call.
  - Buttons: "New transfer" (primary) goes to `ROUTES.transfer`. "Statements" goes to `ROUTES.transactions`, where the design lists statements.
- **Balance cards:** one per account from `GET /api/accounts`, in API order.
  - Label from a `type` to label map in `client/src/constants.ts`: `current` is "Current account", `savings` uses the active name from GET `/api/savings` matched by accountId, falling back to "Savings" if unavailable, `credit_card` is "Credit card". An unknown type shows the raw value.
  - Then "·· <numberLast4>", the balance with `formatUsd` (e.g. `−$630.45`), and a subtitle: "Available balance" for `current` and `savings`, "Outstanding balance" for `credit_card`.
  - The `current` card uses the dark style from the design.
- **Recent activity:** the first 5 items of `GET /api/transactions?page=1`.
  - Columns: Date ("2 Dec", day and short month in UTC), Description, Category (empty when `null`), Amount (`formatUsd` with a plus sign; positive amounts in the positive color).
  - "View all" goes to `ROUTES.transactions`.
- **Quick actions:** links. "Send money" goes to `ROUTES.transfer`, "Download statement" to `ROUTES.transactions` and "Update contact details" to `ROUTES.profile`.
- **Messages (static):** title "Messages", badge "1 new", the text "Support replied to “Card declined abroad”." and an "Open conversation" link to `ROUTES.support`.
- **Shared client pieces:**
  - `Account` type (`id`, `type`, `numberLast4`, `balanceCents`, `dailyLimitCents`) in `client/src/types.ts`, because Transfer uses it too.
  - `API.accounts` (`/accounts`) and `API.transactions` (`/transactions`) in `client/src/constants.ts`, next to CMP-8's `logout`. If slice C adds `API.transactions` first, the same key and value is kept once.

### Sample rows (removed in CMP-33)

Until CMP-13 merged, a `404` from `GET /api/transactions` made Recent activity show the design's 5 rows from `sample-activity.ts`, with a "Sample data" badge and an explanation line. CMP-33 deleted the file, the `404` fallback, the badge, the line and their styles (`dashboard__sample-badge`, `dashboard__sample-note`). Recent activity now shows only real data; every error from the transactions request, `404` included, shows the error message in the card, and `401` still goes to Login. The Messages widget is unchanged.

### Money formatting

`client/src/lib/format.ts` (added by CMP-10) holds the only `formatUsd`, shared by the Dashboard and CMP-14's Transactions page (PR #27); there is no second copy.

```ts
// Formats whole cents as US dollars: 481220 → "$4,812.20", -63045 → "−$630.45".
// showPlus adds "+" to positive amounts: 320000 → "+$3,200.00".
export function formatUsd(cents: number, showPlus?: boolean): string;
```

- It works on whole cents with integer math, so there are no rounding errors.
- It uses the minus sign `−` (U+2212), as in the design.

### Theme

- Use only variables from `client/src/theme.css`. No hex colors or font names in `dashboard.css`.
- The dark `current` card uses `--color-sidebar` (from CMP-8). The primary button and links use `--color-primary`.
- If the Dashboard needs a variable that is not in `theme.css` when it is built, use the one a teammate has already merged with the same purpose. Only if none exists, add a new variable with a new name. Existing values are never changed and no variable is defined twice.
- Applied to the current `main`:
  - **Reused:** `--color-surface`, `--color-text`, `--color-text-muted`, `--color-border` (`#cbd5e1`, so card borders are a shade darker than the `#e2e8f0` first measured from the design) and `--color-error-text` (`#991b1b`) for error messages, instead of a new `--color-error`.
  - **Added:** `--color-divider`, `--color-positive`, `--color-primary-soft`, `--color-primary-dark`, `--color-on-primary`, `--radius-card` and `--space-xs` to `--space-xl`. Slice C's and slice D's pages use the same names; after their merges each is defined once in `theme.css`.

### Loading and errors

- Accounts and transactions load in parallel. Each section has its own state, so one failing request does not hide the other.
- While loading: "Loading…" in that section.
- On error: the server's message in that section (`role="alert"`), or "Cannot reach the server" on a network failure. The rest of the page still works.
- Empty: "No accounts yet." and "No recent activity."
- Expired session: if either request returns `401`, the page goes to the Login page (`<Navigate to={ROUTES.login} replace />`), the same way `RequireAuth` handles it.

## Acceptance criteria

- [ ] `GET /api/accounts` as Dana (100245, logged in with a real session) returns 3 accounts in id order: `current` 0245 `481220`, `savings` 0388 `1240000`, `credit_card` 4821 `-63045`, with exactly the keys `id`, `type`, `numberLast4`, `balanceCents`, `dailyLimitCents` and (since CMP-12) `dailyUsedCents`.
- [ ] Money fields are JSON numbers, not strings.
- [ ] As Yoav (100317) it returns only account 0317; as Maya (100512) only 0512. As admin (100001) it returns `[]`.
- [ ] `GET /api/accounts?userId=100317` as Dana still returns only Dana's accounts; user ids in headers are ignored too.
- [ ] Without a session, with an unknown `sid`, with a `sid` that was logged out, with an expired session, or for a user locked after logging in, it returns `401 { error: "Not logged in" }`. The locked seed user cannot log in.
- [ ] A database error returns `500 { error: "Something went wrong" }` with no SQL or stack trace.
- [ ] The accounts query is parameterized (`$1`); no SQL is built from strings.
- [ ] CMP-10 adds no migration or seed of its own. If the team agrees to include it, the timestamp correction applies on an empty database and on an existing one, and refuses (without changing data) when a `NULL` timestamp exists.
- [ ] `/overview` is shown inside the merged AppShell, and Overview is the active sidebar link. All other routes are unchanged.
- [ ] The Dashboard reads the user from `useOutletContext<User>()` as passed on by AppShell: the header shows "Good …, Dana" and "Customer ID 100245", and no "Last login".
- [ ] The three cards show "Current account ·· 0245 $4,812.20 Available balance", "Savings ·· 0388 $12,400.00 Available balance" and "Credit card ·· 4821 −$630.45 Outstanding balance".
- [ ] Recent activity shows the first 5 items of `GET /api/transactions?page=1` in the order the server returns them, with formatted date, description, category and amount.
- [ ] There is no sample data: no `sample-activity.ts`, no "Sample data" badge or explanation line, and a `404` from the transactions request shows an error like any other failure.
- [ ] "View all", "New transfer", "Statements" and the 3 quick actions go to the routes above without a full page reload.
- [ ] The Messages widget shows the static text and links to `/support`.
- [ ] If either request fails, its section shows an error and the other section still renders. The screen is never blank.
- [ ] `formatUsd(481220)` is `$4,812.20`, `formatUsd(-63045)` is `−$630.45`, `formatUsd(320000, true)` is `+$3,200.00`.
- [ ] `dashboard.css` has no hex colors or font names. No existing `theme.css` value is changed and no variable is defined twice.
- [ ] "Log out" from the Dashboard still works as in CMP-8.
- [ ] No new library. `npm run lint` and `npm run format:check` pass at the root. Client lint, typecheck and build pass. Server lint, typecheck and tests pass.

## Open questions

1. **Timestamp correction (whole team):** include `005_transactions_created_at_not_null.sql` and the `specs/db-schema.md` change in the CMP-10 PR, or submit it as its own PR after CMP-10? Either way it is the same, unchanged change.
2. **Rows without a timestamp (whole team):** none were found, but if a teammate's database has some, the migration stops the server. Who decides what those rows get (a known real date, or deleting test rows)? The migration will not guess.

### Resolved

- **Order of tied rows (slice C):** CMP-13's agreed contract breaks ties by `id DESC`, so Dana's 5th row is "Transfer to current account −$500.00" (both legs of that seed transfer share `2026-11-28T09:00Z`), where the design shows "Transfer from savings +$500.00". The Dashboard keeps the server's order.
- **Merge order with slices C and D:** after PRs #5, #10, #25 and #27, the shared `theme.css`, `ROUTES` and `API` entries each appear once on `main`.
