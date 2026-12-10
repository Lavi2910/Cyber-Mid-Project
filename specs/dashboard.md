# Spec: Dashboard (Overview page) and accounts API

- **Owner:** Adi (slice B)
- **Status:** Draft
- **Jira:** CMP-10

> **Review note (2026-12-10):** Adi (spec owner) authorized building CMP-10 before formal team approval, the same way as CMP-8. The status stays **Draft** until the team approves this spec.

## Goal

A signed-in customer opens Overview and sees a greeting, a balance card for each of their accounts, their 5 most recent transactions, quick links to common tasks, and a static messages widget.

## Out of scope

- Schema or seed changes. CMP-10 reads the tables and seed data from CMP-9 (`db/migrations/002_accounts.sql`, `db/seeds/002_accounts.sql`) as they are on `main`.
- "Last login" under the greeting. It is not shown for now.
- Credit card due date ("Due 15 Dec 2026"). The credit card shows "Outstanding balance" instead.
- A new transactions endpoint or any change to slice C's `GET /api/transactions`. Recent activity shows what that endpoint returns.
- Real messages. The Messages widget is static text and does not call the tickets API.
- `GET /api/accounts/:id`, account details, transfers and payees (other slice B tasks).
- The AppShell itself (CMP-8), which this page sits in.

## Dependencies

- **CMP-8 AppShell (slice B):** must be merged first. It adds the AppShell layout route inside `RequireAuth`, the `ROUTES` entries (`overview`, `transfer`, `transactions`, `support`, `profile`) and the sidebar theme variables. Per `specs/app-shell.md`, AppShell reads the user from `RequireAuth` with `useOutletContext()` and passes the same value on with `<Outlet context={...} />`, so the Dashboard gets the `User` with `useOutletContext<User>()`.
- **CMP-13 Transactions API (slice C):** gives `GET /api/transactions`. Until it is merged, Recent activity uses the temporary sample rows described below. They are removed in the integration step.
- **Auth (slice A):** `requireAuth` and `authenticatedUser(req)` from `server/src/lib/auth.ts`, with `DEV_USER_ID` until real login lands. Their signatures do not change.

## API

### `GET /api/accounts` (owned here)

As in `specs/api.md`.

- Auth: `user` (`requireAuth`).
- Returns only the accounts whose `user_id` is the authenticated user's id, which comes from `authenticatedUser(req).id`. The request has no user or account id input, and any query string is ignored.
- `200 { data: [{ id, type, numberLast4, balanceCents, dailyLimitCents, dailyUsedCents }] }`, ordered by `id`. Money is a JSON number in cents.
- `dailyUsedCents` was added by CMP-12 for the Transfer page's Daily limit card (additive; the Dashboard does not show it). It is defined in `specs/transfer-ui.md` and computed by the same function as the transfer daily limit (`server/src/lib/daily-limit.ts`).
- A user with no accounts (for example admin) gets `200 { data: [] }`.
- `401 { error: "Not logged in" }` without a session.
- `pg` returns `BIGINT` as a string. The service turns it into a number only if it is a safe integer; otherwise it throws and the central handler returns `500 { error: "Something went wrong" }`. A rounded value is never sent.

### `GET /api/transactions?page=1` (used, owned by slice C)

As in `specs/api.md` and `specs/transactions-api.md`. The Dashboard shows the first 5 of `items`, in the order the server returns them. Ownership is enforced by that endpoint. The client sends no user or account id.

## Database

No changes and no new migration. Reads `accounts` (`id`, `user_id`, `type`, `number_last4`, `balance_cents`, `daily_limit_cents`) with one parameterized query:

```sql
SELECT id, type, number_last4, balance_cents, daily_limit_cents
FROM accounts
WHERE user_id = $1
ORDER BY id
```

## Server

- `server/src/modules/accounts/accounts-routes.ts`: `GET /` with `requireAuth`.
- `accounts-controller.ts`: takes the user id from `authenticatedUser(req)`, calls the service, sends `{ data }`.
- `accounts-service.ts`: the query above, maps `snake_case` to `camelCase`, checks that `BIGINT` values are safe integers.
- `accounts.test.ts`: uses the same test setup as `tickets.test.ts`.
- `server/src/app.ts`: `app.use('/api/accounts', accountsRouter)`.

## UI

Page `client/src/pages/Dashboard/DashboardPage.tsx` at `ROUTES.overview` (`/overview`), a child route of the AppShell. Styles go in `client/src/pages/Dashboard/dashboard.css`.

- **Header:** "Good morning", "Good afternoon" or "Good evening" (by the browser's local hour: before 12, before 18, otherwise), then the first word of `displayName`, e.g. "Good morning, Dana". Below it: "Customer ID <id>". The user comes from `useOutletContext<User>()`. The page makes no extra `/auth/me` call.
  - Buttons: "New transfer" (primary) goes to `ROUTES.transfer`. "Statements" goes to `ROUTES.transactions`, where the design lists statements.
- **Balance cards:** one per account from `GET /api/accounts`, in API order.
  - Label from a `type` to label map in `client/src/constants.ts`: `current` is "Current account", `savings` is "Savings", `credit_card` is "Credit card". An unknown type shows the raw value.
  - Then "·· <numberLast4>", the balance with `formatUsd` (e.g. `−$630.45`), and a subtitle: "Available balance" for `current` and `savings`, "Outstanding balance" for `credit_card`.
  - The `current` card uses the dark style from the design.
- **Recent activity:** the first 5 items of `GET /api/transactions?page=1`.
  - Columns: Date ("2 Dec", day and short month in UTC), Description, Category (empty when `null`), Amount (`formatUsd` with a plus sign; positive amounts in the positive color).
  - "View all" goes to `ROUTES.transactions`.
- **Quick actions:** links. "Send money" goes to `ROUTES.transfer`, "Download statement" to `ROUTES.transactions` and "Update contact details" to `ROUTES.profile`.
- **Messages (static):** title "Messages", badge "1 new", the text "Support replied to “Card declined abroad”." and an "Open conversation" link to `ROUTES.support`.
- **Shared client pieces:**
  - `Account` type (`id`, `type`, `numberLast4`, `balanceCents`, `dailyLimitCents`) in `client/src/types.ts`, because Transfer uses it too.
  - `API.accounts` (`/accounts`) in `client/src/constants.ts`. `API.transactions` (`/transactions`) is reused if slice C has already added it; otherwise it is added here with that same value.

### Temporary sample rows (until CMP-13 is merged)

`specs/api.md` says Recent activity shows the design's sample rows until slice C's endpoint is ready.

- The 5 rows from the design are kept in a single file, `client/src/pages/Dashboard/sample-activity.ts`, with a comment saying they are temporary.
- They are shown only when `GET /api/transactions` returns `404`, which means the route does not exist yet. Any other error shows the error message instead.
- While they are shown, the card says clearly that they are not the user's data: a "Sample data" badge next to the title, and the line "Example rows from the design. Your transactions will appear here once the Transactions API is connected."
- **Removed in the integration step**, once CMP-13 is on `main`: the file, the `404` check and the label are deleted.

### Money formatting

There is no shared `formatUsd` on `main`. Slice C's `formatUsd` (on `feat/cmp-14`) sits in its own page folder and is not changed by this feature.

`client/src/lib/format.ts` adds:

```ts
// Formats whole cents as US dollars: 481220 → "$4,812.20", -63045 → "−$630.45".
// showPlus adds "+" to positive amounts: 320000 → "+$3,200.00".
export function formatUsd(cents: number, showPlus?: boolean): string;
```

- It works on whole cents with integer math, so there are no rounding errors.
- It uses the minus sign `−` (U+2212), as in the design.
- It has the same name, signature and output as slice C's function, so slice C can switch to it later without any change in behavior.

### Theme

- Use only variables from `client/src/theme.css`. No hex colors or font names in `dashboard.css`.
- The dark `current` card uses `--color-sidebar` (from CMP-8). The primary button and links use `--color-primary`.
- If the Dashboard needs a variable that is not in `theme.css` when it is built, use the one a teammate has already merged with the same purpose. Only if none exists, add a new variable with a new name. Existing values are never changed and no variable is defined twice.

### Loading and errors

- Accounts and transactions load in parallel. Each section has its own state, so one failing request does not hide the other.
- While loading: "Loading…" in that section.
- On error: the server's message in that section (`role="alert"`). The rest of the page still works.
- Empty: "No accounts yet." and "No recent activity."
- Expired session: if either request returns `401`, the page goes to the Login page (`<Navigate to={ROUTES.login} replace />`), the same way `RequireAuth` and the slice C pages handle it.

## Acceptance criteria

- [ ] `GET /api/accounts` as Dana (100245) returns 3 accounts in id order: `current` 0245 `481220`, `savings` 0388 `1240000`, `credit_card` 4821 `-63045`, with exactly the keys `id`, `type`, `numberLast4`, `balanceCents`, `dailyLimitCents` and (since CMP-12) `dailyUsedCents`.
- [ ] Money fields are JSON numbers, not strings.
- [ ] As Yoav (100317) it returns only account 0317. As admin (100001) it returns `[]`.
- [ ] `GET /api/accounts?userId=100317` as Dana still returns only Dana's accounts.
- [ ] Without a session (and with `DEV_USER_ID` empty) it returns `401 { error }`.
- [ ] A database error returns `500 { error: "Something went wrong" }` with no SQL or stack trace.
- [ ] The accounts query is parameterized (`$1`); no SQL is built from strings.
- [ ] No migration or seed file is added or changed.
- [ ] `/overview` is shown inside the AppShell, and Overview is the active sidebar link.
- [ ] The Dashboard reads the user from `useOutletContext<User>()` as passed on by AppShell: the header shows "Good …, Dana" and "Customer ID 100245", and no "Last login".
- [ ] The three cards show "Current account ·· 0245 $4,812.20 Available balance", "Savings ·· 0388 $12,400.00 Available balance" and "Credit card ·· 4821 −$630.45 Outstanding balance".
- [ ] With CMP-13 merged, Recent activity shows the first 5 items of `GET /api/transactions?page=1` in the order the server returns them, with formatted date, description, category and amount.
- [ ] Before CMP-13 is merged, Recent activity shows the 5 sample rows with the "Sample data" badge and explanation line. After integration, the sample file, the `404` check and the label no longer exist.
- [ ] "View all", "New transfer", "Statements" and the 3 quick actions go to the routes above without a full page reload.
- [ ] The Messages widget shows the static text and links to `/support`.
- [ ] If either request fails, its section shows an error and the other section still renders. The screen is never blank.
- [ ] `formatUsd(481220)` is `$4,812.20`, `formatUsd(-63045)` is `−$630.45`, `formatUsd(320000, true)` is `+$3,200.00`.
- [ ] `dashboard.css` has no hex colors or font names. No existing `theme.css` value is changed and no variable is defined twice.
- [ ] No new library. `npm run lint` and `npm run format:check` pass at the root. Client lint, typecheck and build pass. Server lint, typecheck and tests pass.

## Open questions

None.
