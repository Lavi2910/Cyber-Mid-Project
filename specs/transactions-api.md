# Spec: Transactions API

- **Owner:** Leon (slice C)
- **Status:** Agreed
- **Jira:** [CMP-13](https://almoglavi29.atlassian.net/browse/CMP-13)
- **Review note:** [Noam confirmed agreement on the CMP-13 API contract in PR #5](https://github.com/Lavi2910/Cyber-Mid-Project/pull/5#discussion_r4887530615). Slice B's migration 005 merged in PR #23 and is integrated into the CMP-13 test suite, which verifies the `created_at` `NOT NULL` constraint and `DEFAULT now()` behavior.

**Team-approved follow-up (CMP-13 / CMP-14):** The optional `accountId` filter lets CMP-14 show Current account, as designed in `Transactions.dc.html`. Omitting it preserves history across all owned accounts, so Dashboard keeps its existing request and behavior.

## Goal

A signed-in user can retrieve their own transaction history, search descriptions, filter by date and direction, and navigate the results in pages of nine. The same endpoint supplies the first five recent transactions to Slice B's Dashboard.

## Out of scope

- Transactions page and filter controls (CMP-14).
- Statement migration, seed, list and PDF downloads (CMP-15).
- Creating or modifying transactions, account balances or transfers (slice B).
- Authentication implementation, changes to shared middleware or other slices' schemas.
- Account selection UI, other new endpoint parameters, configurable page size and intentional vulnerabilities.

## API

### `GET /api/transactions?q=&from=&to=&type=&page=&accountId=`

Requires `requireAuth`. Obtain the authenticated user ID exclusively from `req.user.id`. Return transactions belonging to that user's accounts only, irrespective of the user's role. Client-supplied user IDs and roles do not affect authorization.

| Parameter   | Type                     | Behavior                                                                                                                  |
| ----------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `q`         | string                   | Optional; case-insensitive literal substring search of `description`; trim surrounding whitespace; empty means no filter. |
| `from`      | YYYY-MM-DD               | Optional; inclusive start of the calendar day in UTC.                                                                     |
| `to`        | YYYY-MM-DD               | Optional; inclusive calendar day in UTC, implemented as an exclusive bound at the start of the following day.             |
| `type`      | `in` or `out`            | Optional; `in` means `amount_cents > 0`, `out` means `amount_cents < 0`; omitted or empty means all.                      |
| `page`      | positive integer         | Optional; defaults to 1; fixed page size 9.                                                                               |
| `accountId` | positive decimal integer | Optional; limit results to this owned account. Omit to include all owned accounts.                                        |

All optional parameters may be omitted. Empty strings for `from`, `to`, `type` and `page` are treated as omitted. An explicitly empty `accountId` is invalid: when present, it must contain only decimal digits and represent a value from 1 to 2,147,483,647 (PostgreSQL INTEGER). Leading zeros are allowed. Nonempty dates must be valid calendar dates in the specified format, excluding year `0000`. Nonempty page values must contain only decimal digits; leading zeros are allowed. Reject reversed date ranges, invalid direction, nonpositive pages, page or offset values outside the safe integer range, and repeated or non-scalar recognized parameters with `400`. Also reject decoded NUL in `q` and bracket notation on recognized keys (including encoded brackets and mixed scalar/bracket forms). Do not use loose coercion or truncate invalid input. Genuinely unknown parameters do not extend the filter contract or affect ownership.

Apply all provided filters together (AND). Treat `%` and `_` in the search term literally rather than as user-defined SQL wildcards. Use bound parameters for all user-provided values. Order by `created_at DESC NULLS LAST, id DESC` and apply pagination after filtering. `total` counts matching transactions across all pages, not the page length. Account ownership, `items` and `total` must use the same PostgreSQL statement snapshot, even when the requested page is empty. A valid page beyond the last page returns an empty array with the requested page and the matching total.

**Success — 200**

Example response (illustrative, not a complete seed result):

```json
{
  "data": {
    "items": [
      {
        "id": 1,
        "accountId": 1,
        "ref": "TX-884102",
        "description": "Salary — Moriah Labs Ltd",
        "category": "Income",
        "amountCents": 320000,
        "balanceAfterCents": 481220,
        "createdAt": "2026-12-02T09:00:00.000Z"
      }
    ],
    "page": 1,
    "pageSize": 9,
    "total": 1
  }
}
```

- Use camelCase API keys; keep DB columns snake_case.
- Money fields and `total` are JSON numbers, not strings. PostgreSQL BIGINT/count values may arrive as strings: convert only after checking safe integer representation; fail via the central error handler rather than silently losing precision.
- Preserve `category: null`. Every returned transaction must have an ISO UTC `createdAt` string. An unexpected null `created_at` on a returned transaction is a data-integrity failure: propagate it to the central error handler. Do not substitute a timestamp, drop the row, or return a null timestamp.
- No results: `200 { "data": { "items": [], "page": 1, "pageSize": 9, "total": 0 } }` for page 1.

**Errors**

- `400 { "error": "Invalid transaction filters" }` (or another short validation message consistent with the shared error convention).
- `401 { "error": "Not logged in" }` via shared auth middleware.
- `404 { "error": "Account not found" }` for both nonexistent and foreign accounts. An owned account with no matching transactions returns `200` with empty items and total zero.
- Unexpected failures reach the shared central handler, returning `500 { "error": "Something went wrong" }` without DB details or stack traces.

## Database

Read-only access to Slice B's `transactions` and `accounts` tables. No migration, seed changes or new columns for this feature.

- `transactions`: `id`, `account_id`, `ref`, `description`, `category`, `amount_cents`, `balance_after_cents`, `created_at`.
- `accounts`: `id`, `user_id` (used for ownership).
- Join `transactions.account_id` to `accounts.id` and require `accounts.user_id` to match the authenticated user ID before counting or paginating. Never filter only by a client-provided account ID.
- Use the existing DB helper, raw SQL, bound parameters, and explicit response columns. Do not alter Slice B's migration or seed.
- Use one parameterized SQL statement to determine account ownership and compute the count and ordered page from the same filtered set. Return the count independently of whether the page contains rows. Do not issue a separate ownership or count query.

CMP-9 has merged into main with `db/migrations/002_accounts.sql` and `db/seeds/002_accounts.sql`. Its seed gives Dana 43 transactions without the filter: 42 for her current account, one for savings, and none for her credit card. There are 45 transactions across all users. The UI mock's current-account heading and total of 42 are not API constants.

Slice B [confirmed in PR #5](https://github.com/Lavi2910/Cyber-Mid-Project/pull/5#discussion_r4874279210) that returning transactions across all owned accounts is compatible with the CMP-10 Dashboard. Dashboard continues to omit the account filter.

[CMP-10 (PR #23)](https://github.com/Lavi2910/Cyber-Mid-Project/pull/23) merged the official [migration 005](../db/migrations/005_transactions_created_at_not_null.sql). It enforces `transactions.created_at TIMESTAMPTZ NOT NULL` and preserves `DEFAULT now()` from migration 002. The CMP-13 integration suite applies migrations 001, 002 and 005 to its isolated schema, checks column metadata, verifies that an explicit `NULL` is rejected with SQLSTATE `23502`, and confirms that omitting the column uses `now()`.

## Implementation

The shared project skeleton (CMP-3) has merged into main. Reuse its DB helper, router registration, async error handling and existing test setup. The official implementation must follow the routes/controller/service architecture in [AGENTS.md on main](https://github.com/Lavi2910/Cyber-Mid-Project/blob/main/AGENTS.md): routes wire the endpoint and auth middleware; the controller validates the request, calls the service and sends the response; the service owns the business rules and parameterized SQL without accessing `req` or `res`.

## UI

No new UI in CMP-13. CMP-14 will use `accountId` for its Current account view and consume this endpoint for Search description, From, To, Type, the five-column table, result count and Previous/Next controls. CMP-10 can consume page 1 and show its first five items. All counts and results are dynamic; do not hardcode mock data.

## Acceptance criteria

- [ ] A signed-in user gets `200` and the exact shared envelope and field names, with page 1 and page size 9 by default.
- [ ] With the reviewed CMP-9 seed and Dana (100245), unfiltered `total` is 43. Pages 1, 5 and 6 return 9, 7 and 0 items respectively, all with `total: 43`. Update fixture-specific assertions if Slice B changes the seed.
- [ ] Empty `q`, `from`, `to`, `type` and `page` behave like omitted parameters; whitespace-only `q` is also ignored. For the reviewed seed, Dana's `q=market`, `q=MARKET` and `q=%20market%20` each return only the two Corner Market rows.
- [ ] A search term containing SQL wildcard characters or quotes is treated as text and cannot change query semantics or expose other users' records.
- [ ] `from=2026-11-30&to=2026-12-02` returns three Dana rows with the reviewed seed. Boundary fixtures include `2026-11-30T00:00:00.000Z` and `2026-12-02T23:59:59.999Z`, and exclude `2026-11-29T23:59:59.999Z` and `2026-12-03T00:00:00.000Z`.
- [ ] `type=in` returns only positive amounts; `type=out` returns only negative amounts. The reviewed Dana seed totals are 3 and 40 respectively. A separate zero-amount row appears without a direction filter but under neither `in` nor `out`.
- [ ] Multiple filters combine with AND and `total` reflects all filters. A no-match filter returns an empty list and total zero.
- [ ] A valid page beyond the last filtered page returns `200` with `items: []`, the requested `page`, `pageSize: 9` and the unchanged filtered `total` (e.g. Dana's `q=market&page=2` has `total: 2`).
- [ ] Verify one parameterized SQL statement supplies ownership, `items` and `total` for nonempty and empty pages, with no fallback query. With and without `accountId`, exercise a concurrent commit that changes the matching rows, including a case where it moves the requested page from empty to nonempty. Verify concurrent ownership changes use that same snapshot.
- [ ] Rows sort by `created_at DESC NULLS LAST, id DESC`: newer timestamps first and higher IDs first for ties. Adjacent pages do not overlap for an unchanged dataset.
- [ ] Invalid dates, reversed ranges, invalid type, zero, negative, fractional, nonnumeric or unsafe `page` values return `400` with `{ error }`. A safe `page` whose `(page - 1) * 9` exceeds the safe integer range also returns `400`.
- [ ] Duplicate or non-scalar recognized parameters, recognized bracket notation (including encoded or mixed forms), decoded NUL in `q`, and year `0000` return `400` with `{ error }`. Decimal-digit pages with leading zeros work; genuinely unknown keys are ignored.
- [ ] Verify ownership in both `items` and `total` in both directions: with the reviewed seed, Dana sees only her 43 rows, and Yoav and Maya each see only their own row. Client-supplied `userId` and `role` do not change authorization. Foreign and nonexistent account IDs return identical 404 responses.
- [ ] With an owned `accountId`, existing filters combine with it before pagination. Dana's current account returns six items on page 5 and none on page 6, both with total 42. Keep both sides of transfer `TX-883870` on their respective accounts. An owned account with no matches returns 200 with total zero.
- [ ] Reject empty, zero, negative, fractional, nonnumeric, oversized, repeated, bracketed and non-scalar account IDs with 400.
- [ ] An authenticated user without accounts, including an admin, gets `200` with `items: []` and `total: 0`.
- [ ] A real login session authorizes the request. A missing, unknown, expired or revoked `sid`, a session for a now-locked user, and a `sid` reused after logout all return `401 { "error": "Not logged in" }`.
- [ ] `amountCents`, `balanceAfterCents` and `total` are JSON safe integers, including when the driver returns strings. Values outside the safe integer range fail without rounding or returning a partial response.
- [ ] PostgreSQL column metadata confirms `created_at` is `NOT NULL` after migration 005. An explicit `NULL` fails with SQLSTATE `23502`; omitting the column stores the transaction timestamp from `DEFAULT now()`.
- [ ] Null `category` stays null, and `createdAt` is an ISO UTC string. If the query unexpectedly returns a transaction with null `created_at`, the service rejects it and HTTP returns the generic `500` without a partial response. Exercise this defense with a malformed query result in the isolated test schema, without weakening the table constraint.
- [ ] Database failures and unsafe numeric conversions reach the shared central handler and return `500 { "error": "Something went wrong" }` without SQL, driver details or stack traces.
- [ ] No other slice's schema, seed, middleware or API contract is changed. No intentional vulnerability or new dependency is introduced.
- [ ] Root `npm run lint` and `npm run format:check`, server lint/typecheck and relevant tests pass using the merged project skeleton.

## References

- [Shared API contract](https://github.com/Lavi2910/Cyber-Mid-Project/blob/main/specs/api.md)
- [DB schema](https://github.com/Lavi2910/Cyber-Mid-Project/blob/main/specs/db-schema.md)
- [Shared contracts](https://github.com/Lavi2910/Cyber-Mid-Project/blob/main/specs/shared-contracts.md)
- [CMP-9 migration and seed PR](https://github.com/Lavi2910/Cyber-Mid-Project/pull/4)
- Supplied `leon.md` and design export `Transactions.dc.html`.
