# Verification: Dashboard and accounts API (CMP-10)

- **Spec:** `specs/dashboard.md` (status still Draft, see its review note)
- **Branch:** `feat/cmp-10-dashboard-integration`, on `main` at `849ceaa` (CMP-8 merged), uncommitted working tree
- **Run on:** 2026-12-10, macOS, Docker Compose, Node 24, Playwright headless Chromium at 1440×900
- **History:** the first round (before real login, using `DEV_USER_ID` on top of an unmerged CMP-8) is in commit `753b835` on `backup/cmp-10-before-integration`. Every check from it was run again here with real sessions; nothing in this file uses `DEV_USER_ID`.

Playwright is **not** a project dependency; it is installed in a throwaway folder only for these checks.

## Results

| Suite                                         | Result      | Notes                                                                                                                                                                                                            |
| --------------------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server tests (`npm test`, real PostgreSQL)    | 24/24 pass  | 14 accounts, 4 auth, 6 tickets. Run twice in a row, same result; no test schema left behind                                                                                                                      |
| Accounts ownership negative control           | 4 fail      | Expected: with `WHERE user_id = $1` removed, the Dana, Yoav/Maya, admin and money tests fail. Restored afterwards                                                                                                |
| Isolation and session negative controls       | 1 fail each | Expected: each of the three tests added for PR #23's review fails alone when its protection is removed (below)                                                                                                   |
| Dashboard in the browser, real login          | 76/76 pass  | Dana, Yoav, Maya, admin; this branch alone and with CMP-13's real endpoint. Re-run after the PR #23 test changes: 70/70 (the 6 CMP-13 checks need the overlay, which was not started again; no app code changed) |
| Money formatting (`client/src/lib/format.ts`) | 23/23 pass  | Same 23 cases on slice C's `formatUsd` (`feat/cmp-14`) also pass; the two function bodies are identical                                                                                                          |
| CMP-8 AppShell suite (67 checks)              | 67/67 pass  | The `/overview` assertion now expects the Dashboard instead of the Coming soon placeholder (see below)                                                                                                           |
| CMP-8 logout suite (35 checks)                | 35/35 pass  |                                                                                                                                                                                                                  |
| CMP-8 login integration suite (27 checks)     | 27/27 pass  | Same update: "Overview is current and shows the Dashboard"                                                                                                                                                       |
| Timestamp migration `005`                     | Pass        | Fresh database, upgrade of a `main` database, re-run, and refusal on a `NULL` row: see below                                                                                                                     |
| Static checks                                 | Pass        | Root `lint` and `format:check`; client `lint`, `typecheck`, `build`; server `lint`, `typecheck`                                                                                                                  |

### Server (`accounts.test.ts`)

Runs the real CMP-9 migrations and seeds in its own schema, logs in through `POST /api/auth/login` and sends each user's `sid` cookie.

**Schema isolation (PR #23 review, as in CMP-13's tests):**

- The test's connections use `search_path` = **only** its own `cmp10_<uuid>` schema. Before, it was `<schema>, public`, so a table missing from the test schema silently resolved to the real `public` table (checked: an unqualified `accounts` in an empty schema read `public.accounts`' 6 rows).
- pgcrypto must already be installed (it is, after `npm run migrate`); the test looks up its schema and creates two wrapper functions in the test schema, `crypt(text, text)` (used by login and the seed) and `gen_salt(text, integer)` (used by the real `seeds/001_auth.sql`). Only those two functions are reachable, not the extension's schema.
- Before the run it records a row count and checksum of `public.users`, `accounts`, `payees` and `transactions`; afterwards it asserts the test schema was dropped and those four are unchanged (a one-cent change flips the checksum). `public.sessions` is left out on purpose: a running dev server may add sessions to it while the test runs.

| Test                                                                                                                 | Result |
| -------------------------------------------------------------------------------------------------------------------- | ------ |
| No cookie, empty `sid`, unknown 64-character `sid`, a user id as `sid` → `401 { error: "Not logged in" }`            | Pass   |
| Dana: 3 accounts in id order, exact keys, money as JSON numbers, exact seed values                                   | Pass   |
| Yoav sees only `0317`, Maya only `0512`; none of their account ids are in Dana's list                                | Pass   |
| `?userId=`, `?user_id=`, `?id=` and a repeated `userId` with other users' values are ignored                         | Pass   |
| `X-User-Id`, `User-Id`, `X-Forwarded-User` headers with Yoav's id are ignored                                        | Pass   |
| Admin session (no accounts) → `200 { data: [] }`                                                                     | Pass   |
| Locked `omer.s` cannot log in: `401`, no cookie                                                                      | Pass   |
| After `POST /api/auth/logout` (`204`) the old `sid` gets `401` on `/api/accounts`                                    | Pass   |
| A `BIGINT` that is not a safe integer → `500 { error: "Something went wrong" }`                                      | Pass   |
| A real PostgreSQL error → `500 { error: "Something went wrong" }`, no SQL or stack                                   | Pass   |
| `±9007199254740991` returned exactly; `±9007199254740992` → `500`                                                    | Pass   |
| Only the test schema is searched; with the `accounts` table renamed away → `500`, never `public`'s rows              | Pass   |
| Expired session: only that session's `expires_at` moved into the past → `401`; the user's other session still `200`  | Pass   |
| User locked after logging in: both of Yoav's sessions → `401`, Dana unaffected; Yoav set back to `active` afterwards | Pass   |

Negative controls for the three new tests (each change made temporarily, then restored; `auth-service.ts` matched `HEAD` afterwards):

| Protection removed                                                 | Result                                                |
| ------------------------------------------------------------------ | ----------------------------------------------------- |
| `public` put back on the test's `search_path`                      | Only "a missing test table is an error…" fails        |
| `AND sessions.expires_at > now()` removed from `findUserBySession` | Only "a session past its expiry time gets 401" fails  |
| `AND users.status = 'active'` removed from `findUserBySession`     | Only "a user locked after logging in gets 401…" fails |

The first round used Omer's account for the money-limit tests. Omer is seeded as **locked**, so with real login he cannot get a session; those tests now use Maya's single account and restore her balance afterwards.

### Browser (Dashboard inside the merged AppShell)

Real server and database. Rows marked "test-only" answer one request in the browser to force an error, a delay, an empty list or a given order; everything else is real.

| Area                                 | What was checked                                                                                                                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Login and guard (real)               | Login page as `dana.k` lands on `/overview` with the Dashboard; signed out, `/overview` goes to `/login` and never calls `/api/accounts`                                                                                |
| AppShell                             | Sidebar and notice; Overview is the only active link; exactly one `<main>` (the Dashboard's, 40px padding; the shell wrapper has none)                                                                                  |
| Header and user context              | "Good morning, Dana" at 09:00; morning/afternoon/evening at 11, 12, 17, 18 and 23:00; "Customer ID 100245"; no "Last login"; `/api/auth/me` only from `RequireAuth` (2 = React StrictMode in dev)                       |
| Cards and ownership (real)           | Dana's 3 exact cards; Yoav sees only "Current account ·· 0317 $8,940.00", Maya only "Current account ·· 0512 $2,305.60"; the browser sends only `GET /api/accounts` and `GET /api/transactions?page=1`, no ids, no body |
| Style                                | Current card `#0B2E2A` with white balance; other cards white with a `#CBD5E1` border (`--color-border`); Space Grotesk headings and balances, Inter body; primary `#0E7C66`; positive `#047857`; no sideways scroll     |
| Sample rows (no CMP-13)              | Real `404` from `/api/transactions` → "Sample data" badge, the explanation line, and the 5 design rows                                                                                                                  |
| Links                                | New transfer, Statements, View all, Send money, Download statement, Update contact details, Open conversation → their routes, no page reload                                                                            |
| Messages                             | "Messages", "1 new", "Support replied to “Card declined abroad”.", "Open conversation"                                                                                                                                  |
| Errors (test-only)                   | Accounts `500` → error in that section (`#991B1B`, `--color-error-text`), activity still shown; transactions `500` or network failure → error, **no** sample rows, cards still shown                                    |
| Loading and empty (test-only)        | Accounts delayed 1.5 s → "Loading…" there while activity shows; "No accounts yet."; "No recent activity." with no sample label                                                                                          |
| Real shape (test-only)               | 7 items in a deliberately unsorted order → the first 5, same order, UTC dates in a UTC+2 browser, `−$0.05`, `+$2,000,000.00`, empty `null` category                                                                     |
| Unauthorized                         | Test-only `401` from either request → Login page. **Real:** session logged out from another tab, then back to Overview → the Dashboard's own `/api/accounts` gets a real `401` → Login page                             |
| Responsive                           | At 1440, 1280, 1200, 1080, 1024, 800 and 700px: cards per row (3, 3, 3, 2, 2, 1, 1), side column beside (≥1280) or below (≤1200), header buttons wrap (≤800); no overflow; cards 360px at 1440                          |
| Wide table and big money (test-only) | A 300-character description scrolls inside its card at 1024px; ±`MAX_SAFE_INTEGER` balances show exactly and stay inside their cards at 1440, 1024 and 700px                                                            |
| Keyboard                             | Tab order: 5 sidebar links, Log out, then the Dashboard in reading order; Dashboard links show a 2px `--color-primary` ring, sidebar items keep CMP-8's white ring; Enter opens the focused link                        |
| Logout (AppShell regression)         | "Log out" on the Dashboard: real `204` → Login; `/overview` afterwards stays signed out                                                                                                                                 |

A 1440×900 screenshot matches the design's layout as in the first round. The only visual change from that round is the card border, which now uses `main`'s `--color-border` (see the spec's Theme section).

**Observed, not asserted:** an admin session that opens `/overview` gets the customer Dashboard with "No accounts yet." and the sample rows. The server returns only the admin's own (empty) data. This is intentional: admin/customer routing was coordinated with Almog and is unchanged in CMP-10 (spec, Coordination).

### CMP-8 regression assertions updated for the Dashboard

The CMP-8 scripts (in `specs/app-shell-verification.md`) were written while `/overview` was a placeholder. Run unchanged on this branch they gave 66/67 and 26/27; the only misses were the two assertions expecting "Overview: coming soon". Those two were updated, and nothing else:

- On `/overview` the page must now be the Dashboard: `main.dashboard` present, no `main.coming-soon`, heading exactly "Good morning|afternoon|evening, Dana". The other four routes still expect their exact "coming soon" heading, and every other assertion is unchanged.
- Results after the update: **67/67**, **27/27**, and the logout suite **35/35**.
- Negative control: with the placeholder temporarily put back on `/overview`, the updated assertion fails (`66/67`, heading "Overview: coming soon"); the router was restored afterwards.

### Real data replaces the sample rows (CMP-13 present)

Leon's unmerged `feat/cmp-13` module was run in a **throwaway overlay**: a copy of this branch's `server/src` in a scratch folder, plus `transactions-controller.ts`, `-routes.ts` and `-service.ts` read with `git show`, the router mounted and its two constants added. A second server (port 3821) and client (5894) used it with the same database, so the same login works on both. Neither branch was changed, and nothing from CMP-13 is in this branch.

| User | Recent activity with CMP-13                                                                                                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dana | The first 5 of the real `items`, in server order, matching the API response row by row; no sample label. The 5th row is the real seed row (see below) |
| Yoav | His only row, "1 Dec Rent from Dana Katz Housing +$1,450.00"; none of Dana's rows                                                                     |
| Maya | Her only row, "22 Nov Transfer to Dana Katz Transfer −$120.00"; none of Dana's rows                                                                   |

No client change is needed when CMP-13 merges: the `404` that triggers the sample rows simply stops happening. The fallback file and check are removed afterwards (see the spec).

Dana's 5th real row is "Transfer to current account −$500.00", where the design and the sample show "Transfer from savings +$500.00": both legs share `2026-11-28T09:00Z` and CMP-13 breaks ties by `id DESC`. The Dashboard keeps the server's order (spec, Open question 3).

### Transaction timestamp correction (`005`, pending team agreement)

Run in the isolated stack's PostgreSQL 16, with the project's own migration runner (`npm run migrate`):

| Case                                                                     | Result                                                                                                                                                                                  |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empty database                                                           | `001`, `002`, `004`, `005`, then all seeds apply. `created_at` is `NOT NULL DEFAULT now()`; 45 seeded rows, 0 `NULL`                                                                    |
| Existing database built with `main`'s `db/` (no `005`), then this branch | Only `005` applies; 45 rows, 0 `NULL`, column `NOT NULL`. A second run: "Database is up to date"                                                                                        |
| Same, but with one row whose `created_at` is `NULL`                      | `Failed to apply migrations/005…`, PostgreSQL `23502` (column contains null values). Rolled back: column still nullable, the row still `NULL`, `005` not recorded. Same on a second run |
| Insert with an explicit `NULL` (rolled back)                             | Rejected by the not-null constraint                                                                                                                                                     |
| Insert with `created_at` left out (rolled back)                          | Gets `now()`                                                                                                                                                                            |
| Running dev databases on this machine (read-only `SELECT`)               | `cmp8-int`: 45 rows, 0 `NULL`; `cmp12-preview`: 47 rows, 0 `NULL`. Both would upgrade cleanly                                                                                           |

`main` has migrations `001`, `002`, `004`; slice C's pending `003_history.sql` (identical on `feat/cmp-15`, `-16`, `-17`) only creates `statements`. No other branch uses `005`.

### Merging with the open branches

Checked read-only with `git merge-tree` against a snapshot of this working tree (a commit object on no branch):

| Branch                        | Result                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `feat/cmp-13` (Leon, API)     | Clean. All five routers mounted; `API.transactions` defined once                                                                                                                                                                                                                                       |
| `feat/cmp-14` to `-17` (Leon) | Conflicts in the same files as against `main` alone (those branches predate CMP-8). CMP-10 adds none. `theme.css` will hold `--color-divider`, `--color-positive`, `--radius-card`, `--space-*` from both sides, same values: keep one                                                                 |
| `feat/cmp-20` (Noam)          | Support integration already coordinated with Noam. Conflicts in the same files as against `main` alone. `theme.css` auto-merges with `--color-primary-soft`, `--color-primary-dark`, `--color-on-primary` twice, same values: keep one. The duplicate `ROUTES.support` reported for CMP-8 is unchanged |

### Not verified

- **Deeper paths** such as `/transactions/123`: no such route exists yet.
- **Stopped databases:** the `NULL` check covered only the two dev databases that were running. Stopped ones were not started; on any of them `005` either applies or refuses without changing data.
- **CMP-13 on `main`:** checked only through the overlay above, not as a merged branch.

## How to reproduce

1. Start an isolated stack. The separate project name gives it its own database volume, so your normal data is not touched. Use a `.env` copied from `.env.example` with a test `SEED_USER_PASSWORD`, free ports, and no `DEV_USER_ID`:

   ```bash
   cp -n .env.example .env
   docker compose -p cmp10-test up -d --build --wait
   ```

2. Server tests, in the stack's server container (it already has the database settings):

   ```bash
   docker exec cmp10-test-server-1 sh -c 'cd /app/server && npm test'
   ```

3. Browser and money checks. Install Playwright outside the repo (`npm init -y && npm install playwright && npx playwright install chromium` in an empty folder), save the two scripts below there, and run:

   ```bash
   BASE=http://localhost:<CLIENT_PORT> API=http://localhost:<PORT> PW=<SEED_USER_PASSWORD> node dashboard-test.mjs
   node money-test.mjs <path to repo>/client/src/lib/format.ts
   ```

   For the CMP-13 rows, build the overlay described above, start a second server and client with `docker compose -p cmp10-test run -d --no-deps` (server: `-v <overlay>/src:/app/server/src -e PORT=… -e CLIENT_ORIGIN=…`; client: `-e CLIENT_PORT=… -e VITE_API_URL=…`), and add `BASE13=… API13=…`.

4. Migration upgrade: create a database in the stack (`CREATE DATABASE upgrade_ok`), run `npm run migrate` against it from a one-off server container with `main`'s `db/` folder mounted (`git archive origin/main db | tar -x -C <dir>`, then `-v <dir>/db:/app/db -e DATABASE_URL=…/upgrade_ok`), then run it again with this branch's `db/`. For the refusal case, insert one transaction with `created_at = NULL` between the two runs.

5. Clean up only what these steps created: remove the one-off containers by name, then `docker compose -p cmp10-test down -v`.

### Browser script (`dashboard-test.mjs`)

```js
// Browser checks for the CMP-10 Dashboard inside the merged CMP-8 AppShell, with real
// session login (no DEV_USER_ID). Real server and database everywhere, except checks
// labelled "test-only", where the browser answers one request itself.
//
// BASE/API: this branch alone (GET /api/transactions answers 404, so the sample fallback shows).
// BASE13/API13: the same branch plus Leon's unmerged CMP-13 module in a throwaway overlay
//               (optional; the real-data checks are skipped when BASE13 is not set).
// PW: the stack's SEED_USER_PASSWORD.
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5893';
const API = process.env.API ?? 'http://localhost:3820';
const BASE13 = process.env.BASE13;
const API13 = process.env.API13;
const PW = process.env.PW;
const SHOT = process.env.SHOT; // optional screenshot path

let failures = 0;
let total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const rowsOf = async (page) =>
  (await page.locator('.dashboard__table tbody tr').allInnerTexts()).map((r) =>
    r.replace(/\s+/g, ' '),
  );

const browser = await chromium.launch();
// UTC+2, so the UTC date checks below fail if dates were shown in local time.
const PAGE_OPTIONS = { viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Jerusalem' };
const USERS = {
  dana: { username: 'dana.k', portal: 'customer' },
  yoav: { username: 'yoav.l', portal: 'customer' },
  maya: { username: 'maya.c', portal: 'customer' },
  admin: { username: 'admin', portal: 'admin' },
};

// Real login through the API, once per user; pages then reuse that session cookie.
const sessions = {};
async function sessionFor(user) {
  if (!sessions[user]) {
    const ctx = await browser.newContext();
    const res = await ctx.request.post(`${API}/api/auth/login`, {
      data: { ...USERS[user], password: PW },
    });
    if (res.status() !== 200) throw new Error(`login ${user}: ${res.status()}`);
    sessions[user] = await ctx.storageState();
    await ctx.close();
  }
  return sessions[user];
}
async function newPage({ user = 'dana', viewport } = {}) {
  const ctx = await browser.newContext({
    ...PAGE_OPTIONS,
    ...(viewport ? { viewport } : {}),
    ...(user ? { storageState: await sessionFor(user) } : {}),
  });
  return ctx.newPage();
}
const closePage = (page) => page.context().close();

// Opens /overview with an optional fixed clock and optional test-only response overrides.
async function openOverview({ user = 'dana', hour, routes = {}, base = BASE } = {}) {
  const page = await newPage({ user });
  if (hour !== undefined) await page.clock.setFixedTime(new Date(2026, 11, 10, hour, 0, 0));
  for (const [pattern, handler] of Object.entries(routes)) await page.route(pattern, handler);
  await page.goto(base + '/overview');
  await page.locator('main.dashboard').waitFor();
  return page;
}
const json =
  (status, body, delayMs = 0) =>
  async (route) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  };

const SAMPLE_ROWS = [
  '2 Dec Salary — Moriah Labs Ltd Income +$3,200.00',
  '1 Dec Rent — transfer to Y. Levi Housing −$1,450.00',
  '30 Nov Corner Market Groceries −$86.30',
  '29 Nov City Transit card top-up Transport −$40.00',
  '28 Nov Transfer from savings Internal +$500.00',
];
const SAMPLE_NOTE =
  'Example rows from the design. Your transactions will appear here once the Transactions API is connected.';

// --- Real login through the Login page lands on the Dashboard ---
{
  const page = await newPage({ user: null });
  await page.goto(BASE + '/login');
  await page.fill('#username', 'dana.k');
  await page.fill('#password', PW);
  await page.click('button[type=submit]');
  await page.waitForURL(BASE + '/overview');
  await page.locator('.dashboard__account').first().waitFor();
  check(
    'real login (Login page) lands on /overview with the Dashboard',
    (await page.locator('main.dashboard').count()) === 1,
  );
  await closePage(page);
}

// --- Signed out (real 401 from /api/auth/me, no stub): no Dashboard, Login page ---
{
  const page = await newPage({ user: null });
  const apiCalls = [];
  page.on('request', (r) => r.url().includes('/api/accounts') && apiCalls.push(r.url()));
  await page.goto(BASE + '/overview');
  await page.waitForURL(BASE + '/login');
  check(
    'signed out: /overview → /login, no Dashboard, no accounts request',
    (await page.locator('main.dashboard').count()) === 0 && apiCalls.length === 0,
  );
  await closePage(page);
}

// --- Dana, real server: AppShell, header, cards, sample activity ---
{
  const meRequests = [];
  const page = await newPage();
  page.on('request', (r) => r.url().endsWith('/api/auth/me') && meRequests.push(r.url()));
  await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0, 0));
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__account').first().waitFor();
  await page.locator('.dashboard__table').waitFor();
  await page.waitForLoadState('networkidle');

  check(
    'inside AppShell (sidebar + notice)',
    (await page.locator('nav[aria-label="Main"]').count()) === 1 &&
      (await page.locator('.app-shell__notice').count()) === 1,
  );
  const current = await page.locator('[aria-current="page"]').allInnerTexts();
  check(
    'Overview is the only active sidebar link',
    current.length === 1 && current[0] === 'Overview',
    current.join(','),
  );
  check(
    'exactly one <main>, owned by the Dashboard',
    (await page.locator('main').count()) === 1 &&
      (await page.locator('main.dashboard').count()) === 1,
  );
  const padding = await page.evaluate(() => [
    getComputedStyle(document.querySelector('.app-shell__content')).padding,
    getComputedStyle(document.querySelector('main.dashboard')).padding,
  ]);
  check(
    'padding only on the Dashboard <main>',
    padding[0] === '0px' && padding[1] === '40px',
    padding.join(' / '),
  );
  check('greeting at 09:00', (await text(page.locator('h1'))) === 'Good morning, Dana');
  check(
    'customer ID, no last login',
    (await text(page.locator('.dashboard__subtitle'))) === 'Customer ID 100245' &&
      !(await page.content()).includes('Last login'),
  );
  check(
    'no extra /auth/me (2 = RequireAuth under StrictMode)',
    meRequests.length === 2,
    `${meRequests.length}`,
  );

  const cards = (await page.locator('.dashboard__account').allInnerTexts()).map((c) =>
    c.replace(/\s+/g, ' '),
  );
  check(
    'three cards with exact seeded balances',
    JSON.stringify(cards) ===
      JSON.stringify([
        'Current account ·· 0245 $4,812.20 Available balance',
        'Savings ·· 0388 $12,400.00 Available balance',
        'Credit card ·· 4821 −$630.45 Outstanding balance',
      ]),
    JSON.stringify(cards),
  );
  const styles = await page.evaluate(() => {
    const cs = (el) => getComputedStyle(el);
    const [dark, light] = document.querySelectorAll('.dashboard__account');
    return {
      darkBg: cs(dark).backgroundColor,
      lightBg: cs(light).backgroundColor,
      lightBorder: cs(light).borderTopColor,
      darkBalance: cs(dark.querySelector('.dashboard__account-balance')).color,
      balanceFont: cs(dark.querySelector('.dashboard__account-balance')).fontFamily,
      headingFont: cs(document.querySelector('main h1')).fontFamily,
      bodyFont: cs(document.querySelector('main.dashboard')).fontFamily,
      primaryBtn: cs(document.querySelector('.dashboard__button--primary')).backgroundColor,
      positive: cs(document.querySelector('.dashboard__amount--positive')).color,
      pageWidth: document.documentElement.scrollWidth,
    };
  });
  check(
    'current card is dark (#0B2E2A) with white balance',
    styles.darkBg === 'rgb(11, 46, 42)' &&
      styles.darkBalance === 'rgb(255, 255, 255)' &&
      styles.lightBg === 'rgb(255, 255, 255)',
  );
  check(
    "card border uses main's --color-border (#CBD5E1)",
    styles.lightBorder === 'rgb(203, 213, 225)',
    styles.lightBorder,
  );
  check(
    'headings and balances use Space Grotesk, body Inter',
    styles.headingFont.startsWith('"Space Grotesk Variable"') &&
      styles.balanceFont.startsWith('"Space Grotesk Variable"') &&
      styles.bodyFont.startsWith('"Inter Variable"'),
  );
  check(
    'primary button and positive amounts use theme colors',
    styles.primaryBtn === 'rgb(14, 124, 102)' && styles.positive === 'rgb(4, 120, 87)',
  );
  check('no horizontal overflow at 1440px', styles.pageWidth === 1440, `${styles.pageWidth}`);

  // Sample rows: shown only because GET /api/transactions answers 404 (CMP-13 not merged).
  check(
    '"Sample data" badge shown',
    (await text(page.locator('.dashboard__sample-badge'))) === 'Sample data',
  );
  check(
    'sample explanation line shown',
    (await text(page.locator('.dashboard__sample-note'))) === SAMPLE_NOTE,
  );
  const rows = await rowsOf(page);
  check(
    '5 sample rows match the design',
    JSON.stringify(rows) === JSON.stringify(SAMPLE_ROWS),
    JSON.stringify(rows),
  );
  check(
    'table headers',
    (await page.locator('.dashboard__table th').allInnerTexts()).join('|') ===
      'Date|Description|Category|Amount',
  );
  check(
    'Quick actions',
    (await page.locator('.dashboard__quick-action').allInnerTexts()).join('|') ===
      'Send money|Download statement|Update contact details',
  );
  check(
    'Messages widget text',
    (await text(page.locator('section[aria-labelledby="messages-title"]'))) ===
      'Messages 1 new Support replied to “Card declined abroad”. Open conversation',
  );

  if (SHOT) await page.screenshot({ path: SHOT });

  // Every link goes to its route with no full reload.
  const links = [
    ['New transfer', '/transfer'],
    ['Statements', '/transactions'],
    ['View all', '/transactions'],
    ['Send money', '/transfer'],
    ['Download statement', '/transactions'],
    ['Update contact details', '/profile'],
    ['Open conversation', '/support'],
  ];
  for (const [name, path] of links) {
    await page.goto(BASE + '/overview');
    await page.locator('.dashboard__account').first().waitFor();
    await page.evaluate(() => (window.__noReload = true));
    await page.locator('main.dashboard').getByRole('link', { name, exact: true }).click();
    await page.waitForURL(BASE + path);
    check(
      `"${name}" → ${path} without reload`,
      await page.evaluate(() => window.__noReload === true),
    );
  }
  await closePage(page);
}

// --- Other customers: each sees only their own account (real sessions) ---
for (const [user, greeting, id, card] of [
  ['yoav', 'Good morning, Yoav', 100317, 'Current account ·· 0317 $8,940.00 Available balance'],
  ['maya', 'Good morning, Maya', 100512, 'Current account ·· 0512 $2,305.60 Available balance'],
]) {
  const page = await openOverview({ user, hour: 9 });
  await page.locator('.dashboard__account').first().waitFor();
  check(`${user}: greeting`, (await text(page.locator('h1'))) === greeting);
  check(
    `${user}: customer ID`,
    (await text(page.locator('.dashboard__subtitle'))) === `Customer ID ${id}`,
  );
  const cards = (await page.locator('.dashboard__account').allInnerTexts()).map((c) =>
    c.replace(/\s+/g, ' '),
  );
  check(
    `${user}: exactly one card, their own`,
    cards.length === 1 && cards[0] === card,
    JSON.stringify(cards),
  );
  await closePage(page);
}

// --- Greeting changes with the browser's local hour ---
for (const [hour, word] of [
  [11, 'morning'],
  [12, 'afternoon'],
  [17, 'afternoon'],
  [18, 'evening'],
  [23, 'evening'],
]) {
  const page = await openOverview({ hour });
  check(
    `greeting at ${hour}:00 is "Good ${word}"`,
    (await text(page.locator('h1'))) === `Good ${word}, Dana`,
  );
  await closePage(page);
}

// --- Test-only response overrides: each section has its own loading, error and empty state ---
const TX = (n, cents, day) => ({
  id: n,
  accountId: 1,
  ref: `TX-${n}`,
  description: `Item ${n}`,
  category: n === 2 ? null : 'Cat',
  amountCents: cents,
  balanceAfterCents: 0,
  createdAt: `2026-11-${String(day).padStart(2, '0')}T23:30:00.000Z`,
});
{
  const page = await openOverview({
    routes: { '**/api/accounts': json(500, { error: 'Something went wrong' }) },
  });
  await page.locator('.dashboard__table').waitFor();
  const alert = page.locator('section[aria-label="Accounts"] [role="alert"]');
  check(
    'accounts 500 → accounts error, activity still shown',
    (await text(alert)) === 'Something went wrong' &&
      (await page.locator('.dashboard__table tbody tr').count()) === 5,
  );
  check(
    "error text uses main's --color-error-text (#991B1B)",
    (await alert.evaluate((el) => getComputedStyle(el).color)) === 'rgb(153, 27, 27)',
  );
  await closePage(page);
}
{
  const page = await openOverview({
    routes: { '**/api/transactions?page=1': json(500, { error: 'Something went wrong' }) },
  });
  await page.locator('.dashboard__account').first().waitFor();
  await page.locator('section[aria-labelledby="recent-activity-title"] [role="alert"]').waitFor();
  check(
    'transactions 500 → activity error (no sample rows), cards still shown',
    (await page.locator('.dashboard__account').count()) === 3 &&
      (await page.locator('.dashboard__sample-badge').count()) === 0 &&
      (await page.locator('.dashboard__table').count()) === 0,
  );
  await closePage(page);
}
{
  // Network failure (no response at all) is an error too, never sample rows.
  const page = await openOverview({
    routes: { '**/api/transactions?page=1': (route) => route.abort('failed') },
  });
  const alert = page.locator('section[aria-labelledby="recent-activity-title"] [role="alert"]');
  await alert.waitFor();
  check(
    'transactions network failure → "Cannot reach the server", no sample rows',
    (await text(alert)) === 'Cannot reach the server' &&
      (await page.locator('.dashboard__sample-badge').count()) === 0,
  );
  await closePage(page);
}
{
  const page = await openOverview({ routes: { '**/api/accounts': json(200, { data: [] }, 1500) } });
  await page.locator('.dashboard__table').waitFor();
  check(
    'accounts still loading while activity is already shown',
    (await text(page.locator('section[aria-label="Accounts"]'))) === 'Loading…',
  );
  await page.locator('section[aria-label="Accounts"] >> text=No accounts yet.').waitFor();
  check('empty accounts → "No accounts yet."', true);
  await closePage(page);
}
{
  const page = await openOverview({
    routes: {
      '**/api/transactions?page=1': json(200, {
        data: { items: [], page: 1, pageSize: 9, total: 0 },
      }),
    },
  });
  await page.locator('text=No recent activity.').waitFor();
  check(
    'empty transactions → "No recent activity." and no sample label',
    (await page.locator('.dashboard__sample-badge').count()) === 0,
  );
  await closePage(page);
}
{
  // Real-endpoint shape: first 5 items in the server's order (deliberately not date-sorted), UTC dates.
  const items = [
    TX(7, 120000, 10),
    TX(2, -5, 30),
    TX(9, 999, 1),
    TX(1, -100, 20),
    TX(5, 2_000_000_00, 15),
    TX(6, 1, 3),
    TX(8, 2, 4),
  ];
  const page = await openOverview({
    routes: {
      '**/api/transactions?page=1': json(200, { data: { items, page: 1, pageSize: 9, total: 7 } }),
    },
  });
  await page.locator('.dashboard__table').waitFor();
  const rows = await rowsOf(page);
  check(
    'real response: first 5 items, server order, UTC dates, exact money, null category empty',
    JSON.stringify(rows) ===
      JSON.stringify([
        '10 Nov Item 7 Cat +$1,200.00',
        '30 Nov Item 2 −$0.05',
        '1 Nov Item 9 Cat +$9.99',
        '20 Nov Item 1 Cat −$1.00',
        '15 Nov Item 5 Cat +$2,000,000.00',
      ]),
    JSON.stringify(rows),
  );
  check(
    'real response: no "Sample data" label',
    (await page.locator('.dashboard__sample-badge, .dashboard__sample-note').count()) === 0,
  );
  await closePage(page);
}
for (const which of ['accounts', 'transactions?page=1']) {
  const page = await newPage();
  await page.route(`**/api/${which}`, json(401, { error: 'Not logged in' }));
  await page.goto(BASE + '/overview');
  await page.waitForURL(BASE + '/login');
  check(
    `test-only: ${which.split('?')[0]} 401 → Login page`,
    new URL(page.url()).pathname === '/login',
  );
  await closePage(page);
}

// --- Real expired session while signed in: the Dashboard's own 401 handling ---
{
  // A fresh session, ended from "another tab"; RequireAuth does not re-check on client
  // navigation, so the Dashboard's /api/accounts call is what meets the real 401.
  const page = await newPage({ user: null });
  const res = await page.context().request.post(`${API}/api/auth/login`, {
    data: { ...USERS.dana, password: PW },
  });
  check('real expired session: fresh login', res.status() === 200);
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__account').first().waitFor();
  await page.getByRole('link', { name: 'Transfer money', exact: true }).click();
  await page.waitForURL(BASE + '/transfer');
  const ended = await page.context().request.post(`${API}/api/auth/logout`);
  const accounts401 = page.waitForResponse((r) => r.url().endsWith('/api/accounts'));
  await page.getByRole('link', { name: 'Overview', exact: true }).click();
  const status = (await accounts401).status();
  await page.waitForURL(BASE + '/login');
  check(
    'real expired session: Dashboard gets a real 401 and goes to Login',
    ended.status() === 204 &&
      status === 401 &&
      (await page.locator('main.dashboard').count()) === 0,
    `logout ${ended.status()}, accounts ${status}`,
  );
  await closePage(page);
}

// --- Responsive layout (real server) ---
const layoutAt = async (width, routes = {}) => {
  const page = await newPage({ viewport: { width, height: 900 } });
  for (const [pattern, handler] of Object.entries(routes)) await page.route(pattern, handler);
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__table').waitFor();
  await page.locator('.dashboard__account').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  const layout = await page.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const cards = [...document.querySelectorAll('.dashboard__account')];
    const content = document.querySelector('.app-shell__content');
    const activity = box(document.querySelector('.dashboard__columns > .dashboard__card'));
    const title = box(document.querySelector('.dashboard__title'));
    const actions = box(document.querySelector('.dashboard__header-actions'));
    const scroll = document.querySelector('.dashboard__table-scroll');
    return {
      pageWidth: document.documentElement.scrollWidth,
      contentOverflow: content.scrollWidth - content.clientWidth,
      cardsPerRow: cards.filter((c) => Math.abs(box(c).top - box(cards[0]).top) < 2).length,
      cardWidth: Math.round(box(cards[0]).width),
      cardOverflow: cards.some((c) =>
        [c, ...c.children].some((el) => el.scrollWidth > el.clientWidth + 1),
      ),
      sideBelow: box(document.querySelector('.dashboard__side')).top > activity.bottom,
      actionsBelowTitle: actions.top >= title.bottom,
      tableScrolls: scroll.scrollWidth > scroll.clientWidth,
      cardBalances: cards.map((c) => c.querySelector('.dashboard__account-balance').textContent),
    };
  });
  return { page, layout };
};
for (const [width, perRow, sideBelow, actionsBelow] of [
  [1440, 3, false, false],
  [1280, 3, false, false],
  [1200, 3, true, false],
  [1080, 2, true, false],
  [1024, 2, true, false],
  [800, 1, true, true],
  [700, 1, true, true],
]) {
  const { page, layout: l } = await layoutAt(width);
  check(
    `${width}px: ${perRow} card(s) per row, side column ${sideBelow ? 'below' : 'beside'}, header ${actionsBelow ? 'wrapped' : 'one row'}, nothing overflows`,
    l.cardsPerRow === perRow &&
      l.sideBelow === sideBelow &&
      l.actionsBelowTitle === actionsBelow &&
      l.pageWidth === width &&
      l.contentOverflow === 0 &&
      !l.cardOverflow &&
      !l.tableScrolls,
    JSON.stringify(l),
  );
  if (width === 1440) {
    check('1440px: cards keep the design width (360px)', l.cardWidth === 360, `${l.cardWidth}`);
  }
  await closePage(page);
}
{
  // Test-only override: one description far wider than the card.
  const long = { ...TX(1, 100, 2), description: 'X'.repeat(300) };
  const { page, layout: l } = await layoutAt(1024, {
    '**/api/transactions?page=1': json(200, {
      data: { items: [long], page: 1, pageSize: 9, total: 1 },
    }),
  });
  check(
    'wide table scrolls inside its card; page and AppShell keep their width',
    l.tableScrolls && l.pageWidth === 1024 && l.contentOverflow === 0,
    JSON.stringify(l),
  );
  await closePage(page);
}
{
  // Test-only override: balances at the safe integer limits.
  const big = [
    {
      id: 1,
      type: 'current',
      numberLast4: '0001',
      balanceCents: Number.MAX_SAFE_INTEGER,
      dailyLimitCents: 0,
    },
    {
      id: 2,
      type: 'savings',
      numberLast4: '0002',
      balanceCents: -Number.MAX_SAFE_INTEGER,
      dailyLimitCents: 0,
    },
    { id: 3, type: 'credit_card', numberLast4: '0003', balanceCents: 1, dailyLimitCents: 0 },
  ];
  for (const width of [1440, 1024, 700]) {
    const { page, layout: l } = await layoutAt(width, {
      '**/api/accounts': json(200, { data: big }),
    });
    check(
      `${width}px: ±MAX_SAFE_INTEGER balances exact and inside their cards`,
      JSON.stringify(l.cardBalances) ===
        JSON.stringify(['$90,071,992,547,409.91', '−$90,071,992,547,409.91', '$0.01']) &&
        !l.cardOverflow &&
        l.pageWidth === width &&
        l.contentOverflow === 0,
      JSON.stringify(l.cardBalances),
    );
    await closePage(page);
  }
}

// --- Keyboard: Tab order, visible focus ring, Enter follows the link ---
{
  const page = await newPage();
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__table').waitFor();
  await page.locator('.dashboard__account').first().waitFor();
  const expected = [
    'Overview',
    'Transfer money',
    'Transactions',
    'Support',
    'Profile & security',
    'Log out',
    'New transfer',
    'Statements',
    'View all',
    'Send money',
    'Download statement',
    'Update contact details',
    'Open conversation',
  ];
  const seen = [];
  for (let i = 0; i < expected.length; i++) {
    await page.keyboard.press('Tab');
    seen.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        return {
          text: el.textContent.trim(),
          ring: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
          inMain: !!el.closest('main'),
        };
      }),
    );
  }
  check(
    'Tab order: sidebar, Log out, then the Dashboard in reading order',
    JSON.stringify(seen.map((s) => s.text)) === JSON.stringify(expected),
    seen.map((s) => s.text).join(' → '),
  );
  const dashboardStops = seen.filter((s) => s.inMain);
  check(
    'every Dashboard link shows a 2px primary focus ring',
    dashboardStops.length === 7 &&
      dashboardStops.every((s) => s.ring === 'solid 2px rgb(14, 124, 102)'),
    [...new Set(dashboardStops.map((s) => s.ring))].join(','),
  );
  check(
    'sidebar items keep the AppShell focus ring',
    seen.slice(0, 6).every((s) => s.ring === 'solid 2px rgb(255, 255, 255)'),
  );
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__account').first().waitFor();
  await page.locator('main.dashboard').getByRole('link', { name: 'Send money' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForURL(BASE + '/transfer');
  check('Enter on a focused link opens its page', new URL(page.url()).pathname === '/transfer');
  await closePage(page);
}

// --- Ownership: the client never sends a user id; the server picks the owner ---
{
  const page = await newPage();
  const sent = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/accounts' || url.pathname === '/api/transactions') {
      sent.push({ path: url.pathname + url.search, method: r.method(), body: r.postData() });
    }
  });
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__account').first().waitFor();
  await page.locator('.dashboard__table').waitFor();
  const paths = [...new Set(sent.map((s) => s.path))].sort();
  check(
    'client requests carry no user or account id',
    JSON.stringify(paths) === JSON.stringify(['/api/accounts', '/api/transactions?page=1']) &&
      sent.every((s) => s.method === 'GET' && !s.body),
    paths.join(', '),
  );
  await closePage(page);
}

// --- Logout from the Dashboard (AppShell regression) ---
{
  const page = await newPage({ user: null });
  await page.context().request.post(`${API}/api/auth/login`, {
    data: { ...USERS.dana, password: PW },
  });
  await page.goto(BASE + '/overview');
  await page.locator('.dashboard__account').first().waitFor();
  const resp = page.waitForResponse('**/api/auth/logout');
  await page.getByRole('button', { name: 'Log out' }).click();
  const status = (await resp).status();
  await page.waitForURL(BASE + '/login');
  await page.goto(BASE + '/overview');
  await page.waitForURL(BASE + '/login');
  check(
    'Log out from the Dashboard: 204 → Login; /overview then stays signed out',
    status === 204 && (await page.locator('main.dashboard').count()) === 0,
  );
  await closePage(page);
}

// --- Observation (not an assertion): an admin session on the customer Dashboard ---
{
  const page = await openOverview({ user: 'admin' });
  await page.locator('section[aria-label="Accounts"] >> text=No accounts yet.').waitFor();
  console.log(
    `INFO  admin session on /overview: Dashboard shown = ${(await page.locator('main.dashboard').count()) === 1}, ` +
      `sample badge = ${(await page.locator('.dashboard__sample-badge').count()) === 1}`,
  );
  await closePage(page);
}

// --- With Leon's CMP-13 endpoint present (throwaway overlay): real data replaces the sample ---
if (BASE13 && API13) {
  for (const user of ['dana', 'yoav', 'maya']) {
    const page = await newPage({ user });
    await page.goto(BASE13 + '/overview');
    await page.locator('.dashboard__account').first().waitFor();
    await page
      .locator('.dashboard__table')
      .or(page.getByText('No recent activity.'))
      .first()
      .waitFor();
    const apiData = await page.evaluate(
      (a) =>
        fetch(`${a}/api/transactions?page=1`, { credentials: 'include' }).then((r) => r.json()),
      API13,
    );
    const fmtDate = new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    });
    const usd = (c, plus) => {
      const sign = c < 0 ? '−' : plus && c > 0 ? '+' : '';
      const a = Math.abs(c);
      return `${sign}$${new Intl.NumberFormat('en-US').format(Math.floor(a / 100))}.${String(a % 100).padStart(2, '0')}`;
    };
    const expected = apiData.data.items
      .slice(0, 5)
      .map((i) =>
        [
          fmtDate.format(new Date(i.createdAt)),
          i.description,
          i.category ?? '',
          usd(i.amountCents, true),
        ]
          .filter((x) => x !== '')
          .join(' '),
      );
    const rows = await rowsOf(page);
    check(
      `CMP-13 real data (${user}): the first 5 real items, in server order, no sample label`,
      rows.length === Math.min(5, apiData.data.items.length) &&
        JSON.stringify(rows) === JSON.stringify(expected) &&
        (await page.locator('.dashboard__sample-badge, .dashboard__sample-note').count()) === 0,
      JSON.stringify(rows),
    );
    if (user === 'dana') {
      check(
        'CMP-13 real data (dana): differs from the sample rows (5th row is the real seed row)',
        JSON.stringify(rows) !== JSON.stringify(SAMPLE_ROWS),
        rows[4],
      );
    }
    if (user !== 'dana') {
      check(
        `CMP-13 real data (${user}): none of Dana's descriptions leak in`,
        !rows.some((r) => /Moriah Labs|Corner Market|Streamly/.test(r)),
      );
    }
    await closePage(page);
  }
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures === 0 ? 0 : 1);
```

### Money script (`money-test.mjs`)

```js
// Checks client/src/lib/format.ts formatUsd directly (Node runs the .ts file as-is).
// Usage: node money-test.mjs <path to client/src/lib/format.ts>
import { pathToFileURL } from 'node:url';
const { formatUsd } = await import(pathToFileURL(process.argv[2]).href);
const MAX = Number.MAX_SAFE_INTEGER; // 9007199254740991
const cases = [
  [[481220], '$4,812.20'],
  [[-63045], '−$630.45'],
  [[320000, true], '+$3,200.00'],
  [[1240000], '$12,400.00'],
  [[-145000, true], '−$1,450.00'],
  [[0], '$0.00'],
  [[0, true], '$0.00'],
  [[-0], '$0.00'],
  [[1], '$0.01'],
  [[-1], '−$0.01'],
  [[5, true], '+$0.05'],
  [[99], '$0.99'],
  [[100], '$1.00'],
  [[101], '$1.01'],
  [[99999], '$999.99'],
  [[100000], '$1,000.00'],
  [[100000000], '$1,000,000.00'],
  [[MAX], '$90,071,992,547,409.91'],
  [[-MAX], '−$90,071,992,547,409.91'],
  [[MAX, true], '+$90,071,992,547,409.91'],
  [[MAX - 1], '$90,071,992,547,409.90'],
];
let failed = 0;
for (const [args, expected] of cases) {
  const actual = formatUsd(...args);
  const ok = actual === expected;
  if (!ok) failed++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  formatUsd(${args.map((a) => (Object.is(a, -0) ? '-0' : a)).join(', ')}) = ${actual}${ok ? '' : ` (expected ${expected})`}`,
  );
}
// Every sign uses U+2212, never a hyphen.
const minusOk = formatUsd(-1).codePointAt(0) === 0x2212;
if (!minusOk) failed++;
console.log(`${minusOk ? 'PASS' : 'FAIL'}  negative sign is U+2212`);
// A fraction of a cent is not valid input: it throws instead of rounding silently.
let threw = false;
try {
  formatUsd(1.5);
} catch {
  threw = true;
}
if (!threw) failed++;
console.log(`${threw ? 'PASS' : 'FAIL'}  formatUsd(1.5) throws instead of rounding`);
console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
```
