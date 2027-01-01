# Spec: Transactions page

- **Owner:** Leon (slice C)
- **Status:** Agreed
- **Jira:** [CMP-14](https://almoglavi29.atlassian.net/browse/CMP-14)
- **Review note:** Leon reports that the team approved displaying Current account instead of All accounts. The implementation from `4ba796f` ([closed PR #12](https://github.com/Lavi2910/Cyber-Mid-Project/pull/12)) is the starting point. The edge-case defaults below are implementation proposals, not independently verified team decisions.

## Goal

A signed-in customer can browse, search and filter their transaction history inside AppShell. The page shows only the customer's current account history.

## Out of scope

- Statements and PDF downloads (CMP-15), profile, and passwords.
- Changes to the AppShell layout, sidebar, session handling or role-based routing.
- Account selection, backend or database changes, new API parameters, new dependencies, and intentional vulnerabilities.

## API

Use [the shared API helper](../client/src/lib/api.ts) with `API.accounts` to call `GET /api/accounts`. Validate the returned [owned accounts](./api.md) before choosing the only account with `type: 'current'`. Use its actual `id` and `numberLast4` to scope history and display `Current account ·· XXXX`; never hardcode account IDs, account digits, counts or seed rows.

Use `API.transactions` to call the merged [CMP-13 endpoint](./transactions-api.md) (`GET /api/transactions`, no body) with the selected `accountId`. Build the query with `URLSearchParams`: always send `accountId` and the one-based `page`, and include only nonempty `q`, `from`, `to`, and `type`. Never send unscoped history requests from this page or supply a user ID, role, or page size. The helper sends the session cookie and the server enforces ownership.

Search is a case-insensitive literal description substring. `from` starts at UTC midnight; `to` includes its entire UTC day. Direction is `in` for positive amounts and `out` for negative amounts; “All” omits `type` and includes zero amounts. Filters combine with AND. Keep server order (newest first, descending ID for ties).

The helper unwraps `200 { data: { items, page, pageSize, total } }`. An item has numeric `id`, `accountId`, `amountCents` and `balanceAfterCents`, string `ref`, `description` and ISO UTC `createdAt`, and string-or-null `category`. The API uses nine rows per page and may return an empty page with a nonzero total.

Before rendering, validate the unwrapped data: the page must match the request, page size must equal nine, pagination values and offset must be safe integers in range, and the row count must match the total and page bounds. Every row must match the selected account ID; reject the whole response if any row is malformed or belongs to a different account. Require positive safe integer IDs, correctly typed item fields, safe integer cents, and valid ISO UTC timestamps in the API's serialized form. Empty out-of-range pages remain valid.

For a current Accounts or Transactions request that returns `401`, replace the location with `ROUTES.login` without showing old financial data. For network, server and invalid-response errors, show a readable error and Retry. Retrying history retains the account ID, applied filters and page.

### Account edge cases (proposed defaults)

- No current account: show a readable empty state and do not request history.
- Multiple current accounts: show an ambiguity message; do not choose one or request history.
- Malformed Accounts response: show an error and Retry; do not request history.
- Scoped Transactions `404`: explain that the current account is unavailable and offer to reload owned accounts. If the same account is still selected, retry its applied request; if the current account has changed, start its history on page 1. Never fall back to unscoped history.
- No account selector in CMP-14.

## Database

No changes. CMP-13 reads the existing PostgreSQL `transactions` and `accounts` tables and owns the ownership checks. Use existing migrations and seed data for verification.

## UI

- Replace the Transactions placeholder with the page at `RequireAuth → AppShell → /transactions`. Keep the existing sidebar link and Dashboard “View all” link. `RequireAuth` checks `/api/auth/me` before mounting the page; reuse that guard without an extra session request. Render “Transactions” with the Current account subtitle once the account is resolved.
- Start with empty draft and applied filters, Type “All,” and page 1. Search, From, To and Type edits stay in the form until Filter is submitted. Use the shared Savings calendar for From and To, with Today and individual Clear actions. Allow historical dates. Trim search and compare `YYYY-MM-DD` date strings without timezone conversion. Reject reversed dates with an accessible message and no request. An unchanged submission refreshes page 1.
- Keep Type a native select and inset its arrow from the right border using shared spacing tokens without changing the control height or other styling.
- Place a same-height, outlined Clear button immediately after the green Filter button. Keep the buttons together and let the controls wrap at narrow widths without page overflow. Clear does not submit or validate the form: it resets all draft controls and date errors, and immediately loads unfiltered page 1 for the same current account without reloading or resetting Monthly Statements.
- Fetch when the applied request changes. Pagination and Retry preserve the account ID and applied filters, ignoring unsubmitted edits. Ignore superseded and unmounted responses from both endpoints. Announce loading, errors and results accessibly; never present previous rows or counts as the new result.
- Match the supplied design's rounded white cards, green Filter button and Date, Description, Reference, Amount and Balance columns. Right-align money, use monospace references and green positive amounts. Do not duplicate the shell or include the statements card. Reuse [shared theme tokens and bundled Inter and Space Grotesk](../client/src/theme.css). On narrow layouts, the table's labeled, keyboard-focusable region scrolls horizontally without widening the shell.
- Format dates in UTC using `en-GB` (e.g. `2 Dec 2026`). Reuse [`formatUsd`](../client/src/lib/format.ts) for exact two-decimal cents: pass `true` for amounts to show a plus sign on positives, and use the default for balances. Both show a minus sign on negatives and no sign on zero. Render user data as React text and do not persist transactions in browser storage.
- Compute the result range from API page metadata and actual rows. Disable Previous on page 1 and Next on the final page. For zero matches show “No transactions found.” If the page no longer exists, show the matching total without an invalid range and let Previous return to the last available page.

## Dashboard

Dashboard stays unchanged, including its sample fallback and its unscoped `GET /api/transactions?page=1` request.

## Acceptance criteria

### Integrated browser checks

Run against the merged client, Express API and PostgreSQL stack with existing migrations and seeds in an isolated development database. Sign in through the actual Login page and use real API responses for these checks. Do not reset a shared database.

- [ ] Signed out, opening `/transactions` redirects to Login before requesting history. Signed in, the sidebar and Dashboard “View all” open the same AppShell child. Refresh keeps the shell and active Transactions link and rechecks the session. Log out via AppShell; reopening the URL redirects to Login.
- [ ] With the official seed, Dana sees `Current account ·· 0245`, `Showing 1–9 of 42`, and `Showing 37–42 of 42` on page 5 with Next unavailable. Verify that the +$500.00 transfer from savings is visible and the −$500.00 transfer to current account is absent. Check that every history request carries the resolved current account ID. In a separate session, Yoav sees `Current account ·· 0317` and only his own row and total.
- [ ] Draft edits don't fetch or affect paging. Applying filters resets to page 1; applying the same filters refreshes. For Dana, `market`, `MARKET` and `market` padded with spaces each match 2. The range `2026-11-30` through `2026-12-02` matches 3; Money in matches 3 and Money out matches 39. Combine filters, verify a no-match state, and confirm reversed dates are announced without a request. Verify dates and date-filter requests in a non-UTC browser timezone.
- [ ] An expired or revoked real session redirects to Login on the next protected request without retaining rows or totals. Exercise real logout as well.
- [ ] Compare the supplied design at desktop and narrow widths. Use a narrow viewport and keyboard to check focus, form labels, announcements, paging and the table's horizontal scroll region. Verify the bundled fonts load without external font requests.
- [ ] Dashboard Recent activity matches the first five items from the real unfiltered page 1 in server order.

### Error and regression checks

- [ ] For the final filter-control review, check the inset Type arrow, native keyboard interaction, and wrapping at desktop and narrow widths. Clear applied filters, unsubmitted edits, reversed dates with a visible error, and a later page. Each Clear requests only `accountId` and `page=1`, and leaves Monthly Statements unchanged. Clear while a filtered request is pending and confirm its late response cannot replace the cleared results.
- [ ] Use browser-only delay/fault injection for failure cases: network or server error and malformed success show Retry without prior rows or counts; Retry sends the same page and applied filters even with draft edits. Check malformed, missing and multiple current-account responses and scoped `404` recovery separately using browser-only fault injection. Deliver an older success, error and `401` after a newer request, and complete a request after navigating away; none updates the current UI or redirects it.
- [ ] An empty out-of-range page reports the matching total without an impossible range and Previous returns to the last available page.
- [ ] Run `npm --prefix client test` on Node 24.23.0. Cover account resolution, scoped URLs, foreign-account rejection, fixed page size, UTC dates, exact signed currency at safe-integer extremes, malformed payloads and valid empty pages. No seed rows or counts are embedded in the client.
- [ ] Client and server tests and typechecks, root lint and formatting checks, client production build, and `git diff --check` pass.
