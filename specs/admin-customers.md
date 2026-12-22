# Spec: Admin customer directory (CMP-21, first increment)

- **Owner:** Noam (slice D)
- **Status:** Agreed
- **Jira:** CMP-21
- **Approval:** Noam approved the customer-only increment on 2026-12-07.

## Goal

An administrator can open `/admin`, search customer users and inspect their total account balances in USD. Reuse the existing local CMP-21 implementation on current main rather than rebuilding it.

## Out of scope

- All KPI cards and `GET /api/admin/stats`, pending the authoritative transfer classification rule from slice B. No placeholder statistics or changes to that shared contract.
- Editing users, resetting passwords, Admin login, support inbox (CMP-22), audit log (CMP-23), customer AppShell (CMP-8), pagination, new libraries and schema/seed changes.

## API

`GET /api/admin/users?q=` runs `requireAuth` followed by `requireAdmin`. Return `401 { error: "Not logged in" }` without authentication and `403 { error: "Admins only" }` for a customer.

Return `200 { data: [{ id, displayName, username, role, status, balanceCents }] }` with customer-role users only, including locked customers. Search is a case-insensitive literal substring in username, display name or email; `%` and `_` remain literal. Missing or whitespace-only `q` returns all customers. An unmatched search returns `{ data: [] }`. Sort by lowercased display name, then ID, ascending.

A repeated or structured `q`, or a value containing a null byte, returns `400 { error: "Search must be a single text value" }`. Unexpected failures use the existing central `500 { error: "Something went wrong" }` handler, without SQL or stack traces in the response.

## Database

Read existing `users` and `accounts` with parameterized SQL. Sum all account balances for each customer, including negative balances; a customer with no accounts has zero. Convert the PostgreSQL aggregate to a JSON number only if it is a safe integer; otherwise fail through the central handler. Do not change migrations, seeds or other slices' schemas.

## Server integration

- `server/src/modules/admin/admin-routes.ts`: map GET `/users` to its controller behind the existing auth middleware.
- `admin-controller.ts`: validate the query, call the service and send JSON.
- `admin-service.ts`: reuse the existing customer search/aggregate query and safe-integer conversion.
- Mount `/api/admin` in the current Express app without replacing its existing error handling or ticket routes.
- Run real-DB tests in an isolated temporary schema that cannot fall back to `public`. Expose only the required `pgcrypto` functions inside that schema so the shared test command can keep its normal concurrency.

## UI

Keep `AdminLayout`, `AdminCustomersPage` and their styles in `client/src/pages/Admin/`. The page owns its customer request lifecycle because it is the only consumer. Place `/admin` under `RequireAuth`; the layout checks the authenticated user's admin role and forwards the context through its Outlet. Non-admin users see Access denied and a link home. The layout logs out through the existing `POST /api/auth/logout` contract and returns the user to `/admin/login`; a failed logout keeps the user in place and shows an error. API authorization remains independent of the UI.

The sidebar has a Customers link only. The table displays name/username, ID, role, readable status, total balance in USD and disabled Edit/Reset password controls. Use the shared `formatUsd` helper for exact currency formatting and keep the search delay in client constants. Reuse the shared theme values; no redesign or extra navigation.

The shared currency helper formats whole units and remaining cents separately so even safe-integer balances near the JSON limit do not lose a cent through floating-point division.

Use the shared API helper. Search automatically, ignore stale responses, and show loading, server error with Retry, empty directory and no-search-match states. Retry repeats the current search. Opening `/admin` without a session, or receiving a later `401`, redirects to `/admin/login`; a `403` response leaves the admin area and redirects home. Validate successful customer payloads before rendering so malformed data uses the normal error state instead of crashing the page. Disabled actions send no requests. The table may scroll horizontally within its region on narrow screens; the page itself must not overflow.

Successful directory responses contain private customer and balance data and therefore send `Cache-Control: private, no-store`.

## Acceptance criteria

- [x] The endpoint returns the specified `401`, `403`, `200` and `400` responses; only customer users are listed.
- [x] Search matches username, display name and email case-insensitively, treats `%`/`_` literally, and returns deterministic ordering or an empty list as appropriate.
- [x] Balances include every account, negative values and zero for no accounts; unsafe sums return the central `500` without leaking details.
- [x] `/admin` is protected, preserves user context and shows the customer table with USD balances for admins.
- [x] Loading, error/retry, empty and no-match states work; older search responses do not replace newer results; disabled actions make no requests.
- [x] Expired sessions and revoked admin access leave the admin area, and malformed successful payloads show the normal error state.
- [x] Admin logout uses the shared auth endpoint, handles an already-expired session and reports unexpected failures without pretending to log out.
- [x] Customer directory responses prevent shared or browser caching of private data.
- [x] Desktop/narrow layout, root lint/format, client typecheck/build and real-DB API tests pass. Existing ticket behavior remains unchanged.
- [x] No statistics endpoint, KPI cards, new dependencies, migrations or seed changes are included.

## Validation - 2026-12-11

- All 70 server integration tests pass sequentially in CI: 14 accounts, 5 admin, 4 auth, 6 tickets and 41 transactions. Admin checks cover authorization, malformed queries, literal search, locked customers, negative/zero/aggregate balances, rejection of unsafe aggregate values and a real login/search/permission/logout/expiry flow against PostgreSQL.
- All 16 client tests pass: 5 admin tests cover payload validation, safe-integer balances, authorization redirects and `/admin/login` routing, while 11 merged transaction tests cover account resolution, requests, response validation and formatting.
- Playwright CLI/Edge checks with intercepted API responses passed for admin access, customer denial, anonymous redirect, USD/negative balances, the exact cent at the largest safe integer, search, out-of-order responses, loading, empty/no-match states and error/retry. They verified no writes and no statistics requests. Desktop and 390px-wide screenshots were inspected; narrow tables scroll within their region.
- A real-browser Edge/Playwright run against the local Vite, Express and PostgreSQL services passed for anonymous redirect, admin login, live customer data, search, customer-role rejection, logout and redirect after expiring the active session in PostgreSQL.
- Root lint/format, server/client typecheck and client production build passed. Browser checks validate UI behavior; API integration tests separately validate real SQL and HTTP behavior.

## Deferred work

Complete the remaining CMP-21 KPI increment once slice B defines how to identify transfers and the reporting-day boundary is agreed. This increment does not change or implement `/api/admin/stats`.
