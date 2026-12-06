# Spec: Transactions page

- **Owner:** Leon (slice C)
- **Status:** Draft
- **Jira:** CMP-14
- **Review note:** Leon authorized local implementation before formal team approval.

## Goal

A signed-in customer can browse transaction history across all owned accounts, search descriptions, and filter by date and direction.

## Out of scope

- Statements and PDF downloads (CMP-15), profile, and passwords.
- AppShell, sidebar, and shared navigation (CMP-8).
- Account selection, backend or database changes, new API parameters, and intentional vulnerabilities.

## API

Use the shared API helper to call authenticated `GET /api/transactions` with no request body. Build the query with `URLSearchParams`: always send the one-based `page`, and send nonempty `q`, `from`, `to`, and `type` only. Never send account/user IDs, role, or page size. Search is a case-insensitive description substring; date bounds are inclusive UTC calendar days; direction is `in` or `out`. Filters combine with AND.

The helper unwraps `200 { data: { items, page, pageSize, total } }`. An item has numeric `id`, `accountId`, `amountCents` and `balanceAfterCents`, string `ref`, `description` and ISO UTC `createdAt`, and string-or-null `category`. Monetary values are safe integers. The API may return an empty page with a nonzero total. See the [CMP-13 API spec](./transactions-api.md).

Before rendering, validate the unwrapped data: the page must match the request, pagination values and offset must be safe integers in range, and the row count must match the total and page bounds. Require positive safe integer IDs, correctly typed item fields, safe integer cents, and valid ISO UTC timestamps in the API's serialized form. Empty out-of-range pages remain valid.

API failures use the shared `{ error }` envelope. Navigate to the existing login route on `401` without showing old rows; show a readable error and Retry on other failures, including network errors and invalid response data.

## Database

No changes. The existing endpoint owns transaction reads and ownership checks.

## UI

- Register `/transactions` under the existing auth guard. Render “Transactions” and “All accounts,” reflecting the API rather than the design's single account.
- Start with empty draft and applied filters, Type “All,” and page 1. Search, From, To and Type edits stay in the form until Filter is submitted. Trim search and compare native `YYYY-MM-DD` date strings without timezone conversion. Reject reversed dates with an accessible message and no request. An unchanged submission refreshes page 1.
- Fetch when the applied request changes. Pagination and Retry preserve applied filters, ignoring unsubmitted edits. Ignore superseded and unmounted responses. Announce loading, errors and results accessibly; never present previous rows or counts as the new result.
- Match the supplied design's rounded white cards, green Filter button and Date, Description, Reference, Amount and Balance columns. Right-align money, use monospace references and green positive amounts. Do not include the design's statements card or shell. Use shared theme variables, system font fallbacks and a horizontally scrollable, keyboard-accessible table on narrow screens.
- Format dates in UTC using `en-GB` (e.g. `2 Dec 2026`). Format USD with exact two-decimal cents. Use `+` or `−` for nonzero amounts, no plus sign on balances, and no sign on zero. Render user data as React text and do not persist transactions in browser storage.
- Compute the result range from API page metadata and actual rows. Disable Previous on page 1 and Next on the final page. For zero matches show “No transactions found.” If the page no longer exists, show the matching total without an invalid range and let Previous return to the last available page.

## Acceptance criteria

- [ ] Direct navigation and refresh reach the protected page. With Dana's existing seed, page 1 shows 9 of 43; page 5 shows 37–43 of 43 and disables Next.
- [ ] Draft edits do not fetch or affect pagination. Filter resets to page 1, trims search and refreshes even for unchanged values.
- [ ] With Dana's seed, `market` and `MARKET` each match 2, `2026-11-30` through `2026-12-02` matches 3, Money in matches 3 and Money out matches 40. Combined filters and no matches render correctly.
- [ ] Reversed dates are announced without a request. An out-of-range page never displays an impossible range.
- [ ] A network or server failure shows Retry for the same request; a newer request or unmount makes stale responses inert. A transaction `401` redirects to login without showing stale data.
- [ ] Dates and signed currency render correctly, including safe-integer extremes; no seed rows or counts are embedded in the implementation.
- [ ] Malformed responses show Retry instead of rows or counts. Run the response validation and formatting unit tests with `npm --prefix client test` on Node 24.
- [ ] Controls, validation and status updates are accessible by keyboard; at narrow widths only the table scrolls horizontally.

## Open questions

- CMP-13 is the branch's API dependency while PR #5 is pending. Confirm team agreement on the contract, including UTC timestamps, before merge.
- CMP-8 owns the eventual AppShell, navigation link and shared Inter/Space Grotesk setup. Integrate the page with that layout when available.
- Slice A owns real login and session integration. The isolated stack can use the current development auth fallback for Dana.
