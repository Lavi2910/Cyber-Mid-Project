# Verification: Dashboard and accounts API (CMP-10)

- **Spec:** `specs/dashboard.md` (status still Draft, see its review note)
- **Branch:** `feat/cmp-10-dashboard`, uncommitted working tree
- **Run on:** 2026-12-10, macOS, Docker Compose, Node 24, Playwright headless Chromium at 1440×900

This records how CMP-10 was checked, so reviewers can repeat it without anyone's scratch files. Playwright is **not** a project dependency; it is installed in a throwaway folder only for these checks.

## Important: CMP-10 needs CMP-8 underneath

CMP-8 (AppShell, PR #3) is not on `main` yet. This branch on its own has no AppShell and no `--color-sidebar`, so the Dashboard is only checked in the browser **on top of CMP-8**: a temporary worktree at `origin/feat/cmp-8-app-shell` with this branch's changes applied (see "How to reproduce"). The three conflicts that produced, and how they were resolved, are listed there.

## Results

### Server (`npm --prefix server test`, real PostgreSQL)

All **12/12** tests pass on this branch (8 accounts, 4 tickets). On top of CMP-8, which also has `main`'s CMP-19 changes, **14/14** pass.

| Accounts test                                                                                      | Result |
| -------------------------------------------------------------------------------------------------- | ------ |
| No signed-in user → `401 { error: "Not logged in" }`                                               | Pass   |
| Dana: 3 accounts in id order, exact keys, money as JSON numbers, exact seed values                 | Pass   |
| Yoav sees only `0317`; `?userId=`, `?user_id=`, `?id=` with Yoav's values are ignored              | Pass   |
| `X-User-Id`, `User-Id`, `X-Forwarded-User` headers with Yoav's id are ignored                      | Pass   |
| Admin (no accounts) → `200 { data: [] }`                                                           | Pass   |
| A `BIGINT` that is not a safe integer → `500 { error: "Something went wrong" }`                    | Pass   |
| A real PostgreSQL error → `500 { error: "Something went wrong" }`, no SQL or stack                 | Pass   |
| `±9007199254740991` (±`MAX_SAFE_INTEGER`) returned exactly as numbers; `±9007199254740992` → `500` | Pass   |

### Live API (isolated Docker stack, `curl`)

| Request                                            | Response                                                                                       |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `GET /api/accounts` as Dana (`DEV_USER_ID=100245`) | `200`, ids 1–3: `current` 0245 `481220`, `savings` 0388 `1240000`, `credit_card` 4821 `-63045` |
| Same with `?userId=100317&user_id=100317`          | Identical to the line above                                                                    |
| As Yoav (`100317`)                                 | `200`, only `current` 0317 `894000`                                                            |
| As admin (`100001`)                                | `200 { data: [] }`                                                                             |
| `DEV_USER_ID` empty, no cookie                     | `401 { error: "Not logged in" }`                                                               |
| `GET /api/transactions?page=1`                     | `404` (CMP-13 not merged), so Recent activity shows the labeled sample rows                    |

### Browser (Dashboard inside the CMP-8 AppShell)

**Dana: 56/56 checks pass. Yoav: 3/3 pass.** Real server and database, except where a row says "test-only override": there the browser answers one request itself, to force an error, a delay, an empty list or a given order.

| Area                        | What was checked                                                                                                                                                                                                                        |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AppShell                    | Sidebar and notice shown; Overview is the only active link; exactly one `<main>` (the Dashboard's, 40px padding; the shell wrapper has none)                                                                                            |
| Header                      | "Good morning, Dana" at 09:00; morning/afternoon/evening at 11, 12, 17, 18 and 23:00; "Customer ID 100245"; no "Last login"                                                                                                             |
| User context                | Name and id come from `useOutletContext`; `/api/auth/me` is called only by `RequireAuth` (2 calls = React StrictMode in dev)                                                                                                            |
| Cards                       | Exactly "Current account ·· 0245 $4,812.20 Available balance", "Savings ·· 0388 $12,400.00 Available balance", "Credit card ·· 4821 −$630.45 Outstanding balance"; Yoav sees only "Current account ·· 0317 $8,940.00 Available balance" |
| Style                       | Current card `#0B2E2A` with white balance; others white; Space Grotesk headings and balances, Inter body; primary button `#0E7C66`; no sideways scroll                                                                                  |
| Sample rows                 | "Sample data" badge and the explanation line; the 5 design rows with exact dates and amounts                                                                                                                                            |
| Links                       | New transfer, Statements, View all, Send money, Download statement, Update contact details, Open conversation → their routes, no page reload                                                                                            |
| Messages                    | "Messages", "1 new", "Support replied to “Card declined abroad”.", "Open conversation"                                                                                                                                                  |
| Errors (test-only)          | Accounts `500` → error in the accounts section, activity still shown; transactions `500` → error (no sample rows), cards still shown                                                                                                    |
| Loading (test-only)         | Accounts delayed 1.5 s → "Loading…" in that section while activity is already shown                                                                                                                                                     |
| Empty (test-only)           | "No accounts yet." and "No recent activity." (no sample label)                                                                                                                                                                          |
| Real shape (test-only)      | 7 items in a deliberately unsorted order → the first 5, same order, UTC dates in a UTC+2 browser, `−$0.05`, `+$2,000,000.00`, empty `null` category                                                                                     |
| Expired session (test-only) | `401` from either request → Login page                                                                                                                                                                                                  |
| Responsive                  | At 1440, 1280, 1200, 1080, 1024, 800 and 700px: cards per row (3, 3, 3, 2, 2, 1, 1), side column beside (≥1280) or below (≤1200), header buttons wrap (≤800); no overflow anywhere                                                      |
| Wide table (test-only)      | A 300-character description scrolls inside the Recent activity card at 1024px; the page and AppShell keep their width                                                                                                                   |
| Big money (test-only)       | Balances of ±`MAX_SAFE_INTEGER` show exactly (`$90,071,992,547,409.91`, `−$90,071,992,547,409.91`) and stay inside their cards at 1440, 1024 and 700px                                                                                  |
| Keyboard                    | Tab order: 5 sidebar links, Log out, then New transfer, Statements, View all, the 3 quick actions, Open conversation; every Dashboard link shows a 2px `--color-primary` ring; Enter opens the focused link                             |
| Ownership                   | The browser sends only `GET /api/accounts` and `GET /api/transactions?page=1`: no user or account id, no body                                                                                                                           |

**With the real CMP-13 endpoint** (Leon's unmerged `feat/cmp-13` transactions module copied into the temporary worktree, then removed): 2/2 pass. Recent activity showed the first 5 of the 9 seeded items in the server's order, with no sample label.

Note for slice C / CMP-9: the 5th real row is "Transfer to current account −$500.00", where the design shows "Transfer from savings +$500.00". Both legs of that transfer share the timestamp `2026-11-28T09:00Z`, and `id DESC` puts the savings-side row first. The Dashboard keeps the server's order, as the spec says.

### Visual comparison with the design (page 3)

A 1440×900 screenshot matches the design's layout: card sizes, the two-column grid (activity 736px, side column 360px), colors, fonts and spacing. These differences are on purpose, from the spec: "Outstanding balance" instead of "Due 15 Dec 2026", no "Last login", and the "Sample data" label while CMP-13 is missing.

### Responsive layout and the 1440px design

The breakpoints are in `dashboard.css`. The sidebar is always 240px, so they are window widths. They were chosen by measuring where the layout first broke without them: at 1200px Recent activity was only 500px wide; at 1024px the balances overflowed their cards; at 700px the header overflowed.

| Window width | Change                                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| above 1200px | None: the design layout                                                                                                              |
| ≤ 1200px     | Quick actions and Messages move below Recent activity                                                                                |
| ≤ 1080px     | 2 balance cards per row                                                                                                              |
| ≤ 800px      | 1 card per row and smaller page padding; the header buttons wrap under the title (they may wrap at any width, but only need to here) |

The table sits in a scroll wrapper, and a very long balance may break onto a second line instead of spilling out of its card.

**The desktop design did not change:** a full-page 1440×900 screenshot taken before the responsive CSS and one taken after are byte-for-byte identical. Two screenshots of the same build are also identical, so the comparison is meaningful.

### Money formatting (`client/src/lib/format.ts`)

**23/23 checks pass**, run on the real file with Node (the "Money script" below). Covered: the design values, `0`, `-0`, `±1` cent, `99`/`100`/`101`, thousands and millions, `±MAX_SAFE_INTEGER` and `MAX_SAFE_INTEGER − 1`, `+` only with `showPlus` and never on zero, the minus sign is U+2212, and a fractional cent (`1.5`) throws instead of being rounded.

Values beyond the safe range never reach the client: the server refuses them (the `±9007199254740992` test above).

### Ownership comes from the server-side user

- **Code:** `accounts-routes.ts` runs `requireAuth` on every route. `accounts-controller.ts` passes only `authenticatedUser(req).id` to the service, and the service filters with `WHERE user_id = $1`. The accounts module never reads `req.query`, `req.body`, `req.params` or `req.headers`.
- **Where the user comes from:** on this branch `requireAuth` loads the user from server config (`DEV_USER_ID`). Slice A's real version reads the `sid` cookie and keeps the same signature. Nothing the client sends picks the user.
- **Tests:** user ids in the query string (`userId`, `user_id`, `id`) and in headers are ignored; Yoav sees only `0317`; the browser sends no ids.

### Static checks

`npm run lint`, `npm run format:check`, client `lint`, `typecheck` and `build`, and server `lint` and `typecheck` all pass, on this branch and on top of CMP-8.

### Not verified

- Real login/logout sessions: slice A's real login is not merged, so users are chosen with `DEV_USER_ID`.
- A "Statements" page: `/transactions` is still CMP-8's "coming soon" placeholder until slice C merges.

## How to reproduce

1. Make a temporary worktree with CMP-8 underneath this branch's changes (nothing is committed or merged):

   ```bash
   git fetch origin
   git add -N client/src/lib/format.ts client/src/pages/Dashboard server/src/modules/accounts
   git diff HEAD > /tmp/cmp10.patch
   git reset client/src/lib/format.ts client/src/pages/Dashboard server/src/modules/accounts
   git worktree add --detach /tmp/cmp10-int origin/feat/cmp-8-app-shell
   cd /tmp/cmp10-int
   git cherry-pick -n fbc3053          # specs/dashboard.md, which CMP-8 does not have
   git apply --3way /tmp/cmp10.patch   # conflicts in constants.ts, router.tsx, theme.css
   ```

   Resolve the three conflicts:
   - `constants.ts`: keep both sides (`logout` and `accounts`, `transactions`).
   - `router.tsx`: keep CMP-8's AppShell routes and replace `<ComingSoon pageName="Overview" />` with `<DashboardPage />`.
   - `theme.css`: keep CMP-8's lines (fonts, sidebar, notice), then add this branch's Dashboard variables. Each variable is defined once.

2. Start an isolated stack on spare ports, so it does not collide with a running stack or touch its data. Copy your `.env` into the worktree with `POSTGRES_PORT=55432`, `PORT=3100`, `CLIENT_PORT=5273`, `CLIENT_ORIGIN=http://localhost:5273`, `VITE_API_URL=http://localhost:3100`, `DEV_USER_ID=100245`, then:

   ```bash
   docker compose -p cmp10-int up -d --build --wait
   ```

3. Server tests (from the repo, against that database):

   ```bash
   DATABASE_URL=postgres://bastion:bastion@localhost:55432/bastion npm --prefix server test
   ```

4. Browser checks. Install Playwright outside the repo (`npm install playwright && npx playwright install chromium` in an empty folder), save the "Browser script" below as `dashboard-test.mjs` there, and run:

   ```bash
   BASE=http://localhost:5273 AS=dana node dashboard-test.mjs
   # Set DEV_USER_ID=100317 in the worktree's .env, then: docker compose -p cmp10-int up -d --wait server
   BASE=http://localhost:5273 AS=yoav node dashboard-test.mjs
   ```

5. Money checks: save the "Money script" below as `money-test.mjs` in the same Playwright folder, and run it there with the path to the repo's file:

   ```bash
   node money-test.mjs <path to repo>/client/src/lib/format.ts
   ```

6. Clean up only what these steps created:

   ```bash
   docker compose -p cmp10-int down -v
   git worktree remove --force /tmp/cmp10-int
   ```

### Browser script

```js
// Browser checks for CMP-10 Dashboard inside the CMP-8 AppShell, against a real isolated stack.
// Usage: BASE=http://localhost:5273 AS=dana|yoav node dashboard-test.mjs
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5173';
const AS = process.env.AS ?? 'dana';
const SHOT = process.env.SHOT; // optional screenshot path

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const text = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();

const browser = await chromium.launch();
// UTC+2, so the UTC date checks below fail if dates were shown in local time.
const PAGE_OPTIONS = { viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Jerusalem' };

// Opens /overview with an optional fixed clock and optional test-only response overrides.
async function openOverview({ hour, routes = {} } = {}) {
  const page = await browser.newPage(PAGE_OPTIONS);
  if (hour !== undefined) {
    await page.clock.setFixedTime(new Date(2026, 11, 10, hour, 0, 0));
  }
  for (const [pattern, handler] of Object.entries(routes)) {
    await page.route(pattern, handler);
  }
  await page.goto(BASE + '/overview');
  await page.locator('main.dashboard').waitFor();
  return page;
}
const json =
  (status, body, delayMs = 0) =>
  async (route) => {
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  };

if (AS === 'yoav') {
  // --- Yoav (DEV_USER_ID=100317): only his own account ---
  const page = await openOverview({ hour: 9 });
  await page.locator('.dashboard__account').first().waitFor();
  check('Yoav: greeting', (await text(page.locator('h1'))) === 'Good morning, Yoav');
  check(
    'Yoav: customer ID',
    (await text(page.locator('.dashboard__subtitle'))) === 'Customer ID 100317',
  );
  const cards = await page.locator('.dashboard__account').allInnerTexts();
  check(
    'Yoav: exactly one card, his own',
    cards.length === 1 &&
      cards[0].replace(/\s+/g, ' ') === 'Current account ·· 0317 $8,940.00 Available balance',
    JSON.stringify(cards),
  );
  await browser.close();
  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

// --- Dana, real server: AppShell, header, cards, sample activity ---
{
  const meRequests = [];
  const page = await browser.newPage(PAGE_OPTIONS);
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
  const expectedCards = [
    'Current account ·· 0245 $4,812.20 Available balance',
    'Savings ·· 0388 $12,400.00 Available balance',
    'Credit card ·· 4821 −$630.45 Outstanding balance',
  ];
  check(
    'three cards with exact seeded balances',
    JSON.stringify(cards) === JSON.stringify(expectedCards),
    JSON.stringify(cards),
  );
  const styles = await page.evaluate(() => {
    const cs = (el) => getComputedStyle(el);
    const [dark, light] = document.querySelectorAll('.dashboard__account');
    return {
      darkBg: cs(dark).backgroundColor,
      lightBg: cs(light).backgroundColor,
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
    (await text(page.locator('.dashboard__sample-note'))) ===
      'Example rows from the design. Your transactions will appear here once the Transactions API is connected.',
  );
  const rows = (await page.locator('.dashboard__table tbody tr').allInnerTexts()).map((r) =>
    r.replace(/\s+/g, ' '),
  );
  const expectedRows = [
    '2 Dec Salary — Moriah Labs Ltd Income +$3,200.00',
    '1 Dec Rent — transfer to Y. Levi Housing −$1,450.00',
    '30 Nov Corner Market Groceries −$86.30',
    '29 Nov City Transit card top-up Transport −$40.00',
    '28 Nov Transfer from savings Internal +$500.00',
  ];
  check(
    '5 sample rows match the design',
    JSON.stringify(rows) === JSON.stringify(expectedRows),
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
  await page.close();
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
  await page.close();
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
  check(
    'accounts 500 → accounts error, activity still shown',
    (await text(page.locator('section[aria-label="Accounts"] [role="alert"]'))) ===
      'Something went wrong' && (await page.locator('.dashboard__table tbody tr').count()) === 5,
  );
  await page.close();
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
  await page.close();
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
  await page.close();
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
  await page.close();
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
  const rows = (await page.locator('.dashboard__table tbody tr').allInnerTexts()).map((r) =>
    r.replace(/\s+/g, ' '),
  );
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
  await page.close();
}
for (const which of ['accounts', 'transactions?page=1']) {
  const page = await browser.newPage(PAGE_OPTIONS);
  await page.route(`**/api/${which}`, json(401, { error: 'Not logged in' }));
  await page.goto(BASE + '/overview');
  await page.waitForURL(BASE + '/login');
  check(
    `expired session (${which.split('?')[0]} 401) → Login page`,
    new URL(page.url()).pathname === '/login',
  );
  await page.close();
}

// --- Responsive layout (real server) ---
const layoutAt = async (width, routes = {}) => {
  const page = await browser.newPage({ ...PAGE_OPTIONS, viewport: { width, height: 900 } });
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
  await page.close();
}
{
  // Test-only override: one description far wider than the card.
  const long = {
    id: 1,
    accountId: 1,
    ref: 'TX-1',
    description: 'X'.repeat(300),
    category: 'Cat',
    amountCents: 100,
    balanceAfterCents: 0,
    createdAt: '2026-12-02T09:00:00.000Z',
  };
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
  await page.close();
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
    await page.close();
  }
}

// --- Keyboard: Tab order, visible focus ring, Enter follows the link ---
{
  const page = await browser.newPage(PAGE_OPTIONS);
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
  await page.close();
}

// --- Ownership: the client never sends a user id; the server picks the owner ---
{
  const page = await browser.newPage(PAGE_OPTIONS);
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
  await page.close();
}

await browser.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
```

### Money script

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
