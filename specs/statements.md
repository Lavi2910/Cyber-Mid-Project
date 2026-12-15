# Spec: Monthly statements

- **Owner:** Leon (slice C)
- **Status:** Agreed
- **Jira:** CMP-15

## Goal

A signed-in customer can see monthly statements for the current account shown on the Transactions page and download the corresponding pre-made PDFs.

## Out of scope

- Runtime PDF generation, uploads, previews, and statement filtering or pagination.
- Changes to transaction queries, filters, pagination, or other slices' schemas.
- New routes in the client, a second sidebar or AppShell, real-session implementation, and intentional vulnerabilities.

## API

Both GET endpoints take no request body and run behind the existing `requireAuth`. The controller gets the actor ID via `authenticatedUser(req)`. In the statements service, use parameterized SQL and join `statements.account_id` to `accounts.id`, filtering by `accounts.user_id` from the authenticated actor. The download query also filters by the requested statement ID in the same query. No role bypass or client-supplied ownership selector.

- `GET /api/statements` → `200 { data: [{ id, accountId, month }] }`, or `200 { data: [] }` if the actor owns none. Return numeric IDs and the first-of-month date as a `YYYY-MM-DD` string, serialized directly from the SQL date without timezone conversion. Sort by month descending, then ID descending. Select only the public fields; never return `file_path`.
- `GET /api/statements/:id/download` → `200` with PDF bytes, not a JSON wrapper. Validate the route parameter with `parsePositiveId` bounded to PostgreSQL's positive `INTEGER` range; invalid IDs return `400 { error: "Invalid statement ID" }`. A nonexistent or non-owned ID, missing or unreadable asset, or unsafe stored path returns the same `404 { error: "Statement not found" }`. Check ownership before touching the filesystem. Neither the request body nor query parameters can choose a file.
- Both endpoints return the shared `401 { error: "Not logged in" }` for unauthenticated requests. Unexpected errors use the shared generic `500` response. Do not disclose filesystem paths, raw I/O errors, or stack traces. Set `Cache-Control: private, no-store` on both endpoints before `requireAuth` so authentication failures and all other error responses carry the same policy.
- For a successful download, set `Content-Type: application/pdf`, `X-Content-Type-Options: nosniff`, `Content-Length` for the exact bytes, and `Content-Disposition: attachment; filename="statement-YYYY-MM-ID.pdf"`. Construct the ASCII filename only from the validated statement month and numeric ID, never from `file_path` or request text. Do not emit `ETag` or `Last-Modified` for the PDF. Conditional cache headers such as `If-None-Match: *` or `If-Modified-Since` must not turn an otherwise successful owned download into a `304`. Bypass automatic freshness handling for the PDF response without bypassing authentication or ownership checks.

### Private PDF storage

Keep pre-made PDFs in a dedicated server-only directory, proposed as `server/assets/statements/`. Resolve the root relative to the server module location, not the process working directory. Do not register it with Express static middleware or put it in Vite's public directory.

Store a relative PDF basename only. Accept only plain ASCII basenames made of letters, digits, hyphens or underscores followed by `.pdf`. Reject absolute paths, directory separators, traversal components and control characters. Resolve the candidate against the canonical statement root and reject any canonical target outside it using a path-boundary-aware check. Reject symlink entries (even in-directory links) and non-regular files. Open read-only without following the final symlink and in nonblocking mode so a FIFO substituted after the path checks cannot stall the request. Check the opened file is regular, and read the small fixture PDFs from that same handle before committing response headers. In production the root and its ancestors must be deployment-controlled and not writable by the app at runtime. Do not expose private locations in headers or error messages.

The current Dockerfile copies the server tree, and Compose bind-mounts the host server tree over that copy. The current writable development bind mount does not enforce production filesystem immutability. Include the fixtures in the server tree and Docker build context so the same module-relative path works locally, in the standalone image, and with the Compose mount. Do not generate files at startup.

### Authentication integration

Reuse the merged `sid` cookie and PostgreSQL session lookup in `requireAuth`; there is no development fallback. Missing, unknown, expired and revoked sessions, and sessions for locked users, return `401`.

## Database

Add [the shared schema's](./db-schema.md) `statements` table in `db/migrations/003_history.sql`:

| Column       | Definition                                     |
| ------------ | ---------------------------------------------- |
| `id`         | `INTEGER` primary key, generated by identity   |
| `account_id` | `INTEGER NOT NULL` referencing `accounts.id`   |
| `month`      | `DATE NOT NULL`, with a first-of-month check   |
| `file_path`  | `TEXT NOT NULL`, private relative PDF basename |

Statement months must be finite, fall on the first day of the month, and be within years 0001–9999 AD inclusive.

Add `db/seeds/003_history.sql`. Join fixture values to the existing unique `accounts.account_number`, not generated account IDs. For Dana's current account (`099-100245`), seed `2026-11-01`, `2026-10-01`, `2026-09-01`, and `2026-08-01`, matching the design. Seed one separate November 2026 statement for Yoav's current account (`099-100317`). Give each row its own matching PDF. Use only fictional training data throughout the PDFs, including document metadata.

The existing runner executes migrations before seeds, records each file separately, and skips applied files. Do not edit older migrations or seeds. Updating a database with those files already applied adds the statements table and seed rows without replaying or modifying existing data.

Each PDF is a pre-generated snapshot of the initial fictional seeded history for its associated account and UTC calendar month. Match by the stable account number and include every matching transaction in chronological order, breaking timestamp ties by transaction ID. Show each transaction's date, description, reference, signed USD amount, and seeded balance after the transaction. Calculate the count and credit and debit totals from integer cents. For an empty period, show “No transactions recorded during this statement period.” and zero totals. Do not invent historical balances or sample transactions. The PDFs do not reflect account activity after the initial seed.

## UI

- Add a **Monthly Statements** card to the existing protected Transactions page. In Leon’s Slice C Transactions mockup, the card titled “Statements” sits beside the wider transaction results card below the filters. Match its rounded bordered surface and divided rows, with the full month and year on the left and a green download icon plus “PDF” on the right. Keep the filter card full width and align the tops of the history and Statements cards. Stack the card below the table when content width is insufficient; keep the labeled, keyboard-scrollable table region. Reuse the existing theme and AppShell without the removed banner. The shared fixed-width sidebar and constrained content area remain at narrow viewports; CMP-15 does not change the shell or claim mobile compliance.
- Fetch the list using the shared JSON `api` helper only after CMP-14 resolves a single valid current account, and again on statement-list Retry. Use the same account object as the subtitle and transaction filter. Validate the entire owned list before filtering by its `accountId`; do not add an API query parameter or an account selector. Missing, ambiguous or unavailable accounts do not show the card. Loading, empty (“No statements available”), and error states belong to this card and do not reset or wait for transaction filters or pagination. Format the date as an English month and year without a local timezone shift. Render only API data; do not embed the four demo rows in the UI.
- Validate the unwrapped list before rendering: both IDs must be positive PostgreSQL integers, statement IDs must be unique, and months must be first-of-month dates in `YYYY-MM-DD` form.
- Add a small `apiBlob(path)` GET helper to the shared API module. Reuse its URL construction, `credentials: 'include'`, network error and JSON error handling; preserve the existing JSON helper and its `expectedStatus` option (Logout requires `204`). Require an exact `200` response with the PDF media type and a nonempty body beginning with the PDF signature. The row initiates a browser save via a temporary object URL, using the same month-and-ID filename convention as the server; release the URL after initiating the save. No new CORS header exposure or browser storage is needed.
- Use a keyboard-operable download button with a month-specific accessible name. Show progress and prevent repeat clicks on that row while its request is pending. A failed download leaves the list visible, announces a row-level error and allows retry. Ignore superseded successes, errors and `401` responses, including across Strict Mode effect restarts. Restarted discovery, an account change, or unmount invalidates pending statements work. A current `401` from Accounts, Transactions, or Statements invalidates the page and redirects to Login; late downloads must not save files.

## Acceptance criteria

Use the existing Node test runner (`npm --prefix server test`, `npm --prefix client test`). For database and HTTP integration tests, follow the transactions suite: random isolated PostgreSQL schemas with no fallback to public application tables, the app on an ephemeral port, and cleanup of only test-owned schemas and filesystem fixtures. Cover the helper with mocked fetch; verify page behavior manually without adding browser-test infrastructure.

- [ ] A fresh isolated database runs the normal migration and seed runner successfully and ends with the four Dana fixtures and the separate Yoav fixture. Verify the FK and reject non-first days, non-finite dates, and dates outside 0001–9999 AD. The authenticated API serializes the accepted boundary months as `0001-01-01` and `9999-12-01`. Rerunning the runner does not duplicate rows.
- [ ] Extract each PDF's text and reconcile its account, UTC period, transaction rows, balances, counts and totals against the seeded records. There are no missing, duplicate, out-of-month or other-account entries, and periods with no seeded transactions show the empty message and zero totals.
- [ ] An isolated copy of the pre-CMP-15 state, with earlier migrations and seeds recorded, upgrades with only the new files applied. Existing rows, including transaction history, remain unchanged.
- [ ] Dana's list returns exactly the four owned rows, newest first, with numeric IDs, timezone-independent first-of-month strings, and no `file_path`. Yoav sees only his fixture; an actor with no statements gets an empty array.
- [ ] A successful owned download returns the exact fixture bytes, PDF content type, safe attachment filename, and private no-store headers and correct `Content-Length`. Conditional cache requests (including `If-None-Match: *`) still return the full PDF with `200`, without `ETag` or `Last-Modified`.
- [ ] Requesting another customer's valid statement ID, including as an admin who does not own it, returns the same `404` as a nonexistent valid ID. No foreign statement metadata or PDF bytes are returned.
- [ ] Both endpoints return `401` with private no-store headers when there is no authenticated actor. Zero, negative, fractional, nonnumeric, and out-of-range IDs return `400` for an authenticated actor.
- [ ] Missing/unreadable files, unsafe stored paths, symlinks pointing outside the root, and non-regular files (including FIFOs) promptly fail with generic `404` responses and no internal paths or file bytes.
- [ ] All seeded PDFs are available to the server both from the standalone Docker image and under Compose with its normal mounts. An owned download succeeds in both; the files have no public static URL.
- [ ] A mixed owned-account list renders only the active current account’s rows and shows the empty state if only another account has statements. Discovery without a unique, available account never requests statements. Superseded responses and downloads cannot affect the page or save files.
- [ ] The card renders the four design months and saves the selected PDF. List loading, empty/error/retry states and download progress/error/retry states leave the transaction results independent; changing transaction filters or pages does not reload the statement list.
- [ ] List and download failures never save a file; a `401` on either request redirects to login. Keyboard controls, status announcements and narrow-screen stacking work without adding another AppShell.
- [ ] The client unit tests cover list validation, English month formatting across timezones, safe filenames, and mocked authenticated PDF responses (including wrong media type, invalid or empty bytes, network failures and HTTP errors).
