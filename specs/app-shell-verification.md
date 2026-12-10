# Verification: AppShell (CMP-8)

- **Spec:** `specs/app-shell.md` (status still Draft, see its review note)
- **Branch:** `feat/cmp-8-app-shell`, PR #22
- **Run on:** 2026-12-10, macOS, Docker Compose, Playwright headless Chromium at 1440×900

This records how the AppShell was checked in a real browser, so reviewers can repeat it without anyone's scratch files. Playwright is **not** a project dependency; it is installed in a throwaway folder only for this check.

There were three rounds. The latest, with real session login, is [Round 3](#round-3-pr-22-review-feedback-2026-12-10); the first two are kept as history.

## Round 1: layout checks (historical, used `DEV_USER_ID`)

| Area                   | Checks | Result | Notes                                                                                                                                                                 |
| ---------------------- | ------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public pages           | 2      | Pass   | `/` and `/login` render without the shell                                                                                                                             |
| Direct load / refresh  | 25     | Pass   | Each of the 5 routes: exact notice, 5 links in order, only its link has `aria-current="page"`, "coming soon" heading, exactly one `<main>`                            |
| Client-side navigation | 5      | Pass   | Clicking each link changes the URL and highlight with no page reload                                                                                                  |
| Colors, sizes, fonts   | 15     | Pass   | Values from the spec's theme table; Inter and Space Grotesk load with every non-localhost request blocked; all 18 font files come from the app                        |
| Padding                | 1      | Pass   | Shell content wrapper has `0px` padding; the page's own `<main>` (ComingSoon) has `32px`                                                                              |
| Scrolling              | 2      | Pass   | Only the content area scrolls; a 4000px-wide block scrolls inside the content area and the page stays 1440px wide                                                     |
| Keyboard focus         | 7      | Pass   | Tab shows a 2px `--color-sidebar-text-active` ring on all 5 links and "Log out"; a mouse click shows none                                                             |
| Signed-out guard       | 5      | Pass   | With `/api/auth/me` answering `401` (test-only stub), every route goes to `/login` without the shell                                                                  |
| Logout failure (real)  | 5      | Pass   | Real server answers `404` (endpoint not merged): sends `POST`, button disabled while waiting, "Could not log out. Try again." shown, URL unchanged, button re-enabled |
| User context (manual)  | 1      | Pass   | See "Manual check" below: child pages received Dana's user; AppShell makes no `/api/auth/me` call during navigation                                                   |

**Total: 67 automated checks passed, 0 failed** (exit code 0). The user-context row is a manual check and is not counted. This round ran before slice A's login was merged: every page was signed in through the old `DEV_USER_ID` fallback, the signed-out guard used a stubbed `401`, and the logout endpoint did not exist yet (hence the real `404`). Round 3 re-runs all 67 with real login. The original script is in git history (commit `7027ce5`).

### Not verified

- ~~**Successful logout**~~: verified with real login in rounds 2 and 3.
- **Deeper paths** such as `/transactions/123` keeping the link highlighted. `NavLink` does this by default, but no deeper route exists yet to open.

### About `min-width: 0` on the content area

Because the content area already has `overflow-y: auto`, its automatic minimum width is already 0, so wide content does not stretch the layout even without the rule. `min-width: 0` keeps it that way if the overflow setting ever changes: with `overflow: visible` the column stayed 1200px wide with the rule and grew to 4000px without it.

## Round 2: integration with real login (merge of `main`, 2026-12-10)

After `main` brought in slice A's real login (`sid` session cookie, `DEV_USER_ID` removed), the shell was checked again against the real API on an isolated stack (`docker compose -p cmp8-int`, own database volume, a test-only `SEED_USER_PASSWORD`). Playwright headless Chromium; only the row marked **mocked** fakes a response.

| Area                         | Checks | Result | Notes                                                                                                       |
| ---------------------------- | ------ | ------ | ----------------------------------------------------------------------------------------------------------- |
| Signed-out guard (real)      | 3      | Pass   | `/overview`, `/transfer` go to `/login`; `/api/auth/me` is `401`                                            |
| Login refusals (real)        | 4      | Pass   | Wrong password, admin on customer portal, locked `omer.s`, customer on admin portal: same message, no move  |
| Customer login and shell     | 3      | Pass   | `dana.k` lands on `/overview`; `sid` is httpOnly, SameSite=Lax, session cookie; notice, 5 links, ComingSoon |
| Client-side navigation       | 5      | Pass   | Each link: only its link is current, no page reload                                                         |
| Refresh and current user     | 2      | Pass   | Refresh on `/transactions` keeps the session and highlight; `/api/auth/me` returns `dana.k` (customer)      |
| Logout success (real)        | 5      | Pass   | `POST` → `204` → `/login`; cookie cleared; old `sid` gets `401`; Back and `/overview` end on `/login`       |
| Remember me (real)           | 1      | Pass   | Ticked: persistent `sid` cookie of 30 days                                                                  |
| Logout, session already gone | 1      | Pass   | Session ended from another tab, dead `sid` sent: server `401`, shell goes to `/login` (spec Behavior)       |
| Logout server error (mocked) | 2      | Pass   | **Mocked** `500`: message shown, URL unchanged, button re-enabled; the real session is still valid          |
| Admin login (real)           | 1      | Pass   | `admin` on `/admin/login` lands on `/admin`                                                                 |

**Total: 27 checks passed, 0 failed.** The first round's script used `DEV_USER_ID`, which no longer exists, so it was not re-run in this round; Round 3 re-runs it with real login.

Observed, not part of CMP-8 (see `specs/app-shell.md`, Out of scope):

- `/admin` has no page yet (slice D), so after admin login React Router shows its default "404 Not Found" error screen.
- An admin session that opens `/overview` gets the customer AppShell, because `RequireAuth` only checks that someone is logged in. The server still decides what each API call returns.

Script `integration-27.mjs` (see [How to reproduce](#how-to-reproduce); `APP`, `API` and `PW` come from the environment):

```js
// Real-API browser checks for CMP-8 AppShell after merging slice A's login.
import { chromium } from 'playwright';
const APP = process.env.APP ?? 'http://localhost:5873',
  API = process.env.API ?? 'http://localhost:3800';
const PW = process.env.PW;
const results = [];
const check = (name, ok, info = '') => {
  results.push([name, ok]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
};
const browser = await chromium.launch();

async function login(page, user, path = '/login') {
  await page.goto(APP + path);
  await page.fill('#username', user);
  await page.fill('#password', PW);
  await page.click('button[type=submit]');
}
const navState = (page) =>
  page.evaluate(() => ({
    links: [...document.querySelectorAll('nav[aria-label=Main] a')].map((a) => a.textContent),
    current: [...document.querySelectorAll('nav [aria-current=page]')].map((a) => a.textContent),
    notice: document.querySelector('.app-shell__notice')?.textContent.trim(),
    h1: document.querySelector('main h1')?.textContent,
    isDashboard:
      !!document.querySelector('main.dashboard') && !document.querySelector('main.coming-soon'),
  }));

// 1. Signed out
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(APP + '/overview');
  await page.waitForURL('**/login');
  check('signed-out /overview redirects to /login', page.url() === APP + '/login');
  await page.goto(APP + '/transfer');
  await page.waitForURL('**/login');
  check('signed-out /transfer redirects to /login', page.url() === APP + '/login');
  const me = await page.evaluate(
    (a) => fetch(a + '/api/auth/me', { credentials: 'include' }).then((r) => r.status),
    API,
  );
  check('signed-out /api/auth/me is 401', me === 401);
  await ctx.close();
}
// 2. Login failures
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(APP + '/login');
  await page.fill('#username', 'dana.k');
  await page.fill('#password', 'wrong');
  await page.click('button[type=submit]');
  const err = await page.locator('[role=alert]').textContent();
  check(
    'wrong password shows error and stays',
    err === 'Wrong username or password' && page.url() === APP + '/login',
    err,
  );
  await login(page, 'admin');
  const err2 = await page.locator('[role=alert]').textContent();
  check(
    'admin on customer portal is refused',
    err2 === 'Wrong username or password' && page.url().endsWith('/login'),
  );
  await login(page, 'omer.s');
  check(
    'locked user is refused',
    (await page.locator('[role=alert]').textContent()) === 'Wrong username or password' &&
      page.url().endsWith('/login'),
  );
  await login(page, 'dana.k', '/admin/login');
  check(
    'customer on admin portal is refused',
    (await page.locator('[role=alert]').textContent()) === 'Wrong username or password' &&
      page.url().endsWith('/admin/login'),
  );
  await ctx.close();
}
// 3. Customer login, shell, navigation, logout
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, 'dana.k');
  await page.waitForURL('**/overview');
  await page.waitForSelector('.app-shell');
  const cookie = (await ctx.cookies(API)).find((c) => c.name === 'sid');
  check(
    'login lands on /overview with httpOnly sid cookie (session cookie without remember)',
    !!cookie && cookie.httpOnly && cookie.sameSite === 'Lax' && cookie.expires === -1,
  );
  let s = await navState(page);
  check(
    'AppShell shows notice and 5 links in order',
    s.notice ===
      'Bastion Bank is a fictional training app for a security course. Never enter real credentials.' &&
      JSON.stringify(s.links) ===
        JSON.stringify([
          'Overview',
          'Transfer money',
          'Transactions',
          'Support',
          'Profile & security',
        ]),
  );
  check(
    // Since CMP-10 the real Dashboard replaces the Overview placeholder.
    'Overview is current and shows the Dashboard',
    JSON.stringify(s.current) === '["Overview"]' &&
      s.isDashboard &&
      /^Good (morning|afternoon|evening), Dana$/.test(s.h1 ?? ''),
    s.h1,
  );
  await page.evaluate(() => {
    window.__noReload = true;
  });
  for (const name of [
    'Transfer money',
    'Transactions',
    'Support',
    'Profile & security',
    'Overview',
  ]) {
    await page.click(`nav[aria-label=Main] a:text-is("${name}")`);
    await page.waitForFunction(
      (n) => document.querySelector('nav [aria-current=page]')?.textContent === n,
      name,
    );
    s = await navState(page);
    const kept = await page.evaluate(() => window.__noReload === true);
    check(
      `nav to ${name}: current link only, no reload`,
      JSON.stringify(s.current) === JSON.stringify([name]) && kept,
      JSON.stringify({ cur: s.current, kept, url: page.url() }),
    );
  }
  await page.goto(APP + '/transactions');
  await page.waitForSelector('.app-shell');
  s = await navState(page);
  check(
    'refresh on /transactions keeps session and highlights Transactions',
    JSON.stringify(s.current) === '["Transactions"]',
  );
  const meName = await page.evaluate(
    (a) => fetch(a + '/api/auth/me', { credentials: 'include' }).then((r) => r.json()),
    API,
  );
  check(
    '/api/auth/me returns dana.k',
    meName.data?.user?.username === 'dana.k' && meName.data.user.role === 'customer',
  );

  // Logout success
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/auth/logout')),
    page.click('nav button:text-is("Log out")'),
  ]);
  await page.waitForURL('**/login');
  check(
    'Log out: POST 204 then Login page',
    resp.status() === 204 && resp.request().method() === 'POST',
  );
  check('sid cookie cleared', !(await ctx.cookies(API)).some((c) => c.name === 'sid'));
  await ctx.addCookies([{ ...cookie }]);
  const old = await page.evaluate(
    (a) => fetch(a + '/api/auth/me', { credentials: 'include' }).then((r) => r.status),
    API,
  );
  check('old sid gets 401 after logout', old === 401);
  await ctx.clearCookies();
  await page.goBack();
  await page.waitForURL('**/login');
  check(
    'Back after logout does not show a signed-in page',
    page.url().endsWith('/login') && !(await page.locator('.app-shell').count()),
    page.url(),
  );
  await page.goto(APP + '/overview');
  await page.waitForURL('**/login');
  check('after logout /overview redirects to /login', page.url() === APP + '/login');
  await ctx.close();
}
// 4. Remember me sets a persistent cookie
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(APP + '/login');
  await page.fill('#username', 'yoav.l');
  await page.fill('#password', PW);
  await page.check('input[type=checkbox]');
  await page.click('button[type=submit]');
  await page.waitForURL('**/overview');
  const c = (await ctx.cookies(API)).find((x) => x.name === 'sid');
  const days = (c.expires - Date.now() / 1000) / 86400;
  check('remember me: persistent cookie ~30 days', days > 29.9 && days <= 30, days.toFixed(2));
  await ctx.close();
}
// 5. Logout when the session is already gone (401) -> Login page
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, 'maya.c');
  await page.waitForURL('**/overview');
  await page.waitForSelector('.app-shell');
  const dead = (await ctx.cookies(API)).find((c) => c.name === 'sid');
  // End the session from a second "tab" of the same browser.
  await page.evaluate(
    (a) => fetch(a + '/api/auth/logout', { method: 'POST', credentials: 'include' }),
    API,
  );
  // Put the now-dead cookie back, as a browser that missed the clear would have it.
  await ctx.addCookies([dead]);
  const sid = await ctx.cookies(API);
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/auth/logout')),
    page.click('nav button:text-is("Log out")'),
  ]);
  await page.waitForURL('**/login');
  check(
    'Log out with an already-ended session (401) goes to Login',
    resp.status() === 401 && page.url() === APP + '/login',
    `status ${resp.status()} sid present ${sid.length}`,
  );
  await ctx.close();
}
// 6. Logout server error (MOCKED 500) -> stays with message
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, 'dana.k');
  await page.waitForURL('**/overview');
  await page.waitForSelector('.app-shell');
  await page.route('**/api/auth/logout', (r) =>
    r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"x"}' }),
  );
  await page.click('nav button:text-is("Log out")');
  const msg = await page.locator('.app-shell__error').textContent();
  const enabled = await page.locator('nav button:text-is("Log out")').isEnabled();
  check(
    '[mocked 500] logout error shown, URL unchanged, button re-enabled',
    msg === 'Could not log out. Try again.' && page.url() === APP + '/overview' && enabled,
  );
  await page.unroute('**/api/auth/logout');
  const still = await page.evaluate(
    (a) => fetch(a + '/api/auth/me', { credentials: 'include' }).then((r) => r.status),
    API,
  );
  check('[mocked 500] real session is still valid', still === 200);
  await ctx.close();
}
// 7. Admin login
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, 'admin', '/admin/login');
  await page.waitForURL('**/admin');
  check('admin login lands on /admin', page.url() === APP + '/admin');
  const body = (await page.locator('body').innerText()).slice(0, 80).replace(/\n/g, ' ');
  console.log('INFO /admin renders:', body);
  await page.goto(APP + '/overview');
  await page.waitForLoadState('networkidle');
  console.log(
    'INFO admin session on /overview: app-shell present =',
    (await page.locator('.app-shell').count()) > 0,
  );
  await ctx.close();
}
await browser.close();
const failed = results.filter(([, ok]) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
```

## Round 3: PR #22 review feedback (2026-12-10)

Re-run after the review of PR #22: strict logout handling, and the original 67 checks with real session login. Isolated stack `docker compose -p cmp8-verify` (own database volume), client on `5883`, API on `3810`, a test-only `SEED_USER_PASSWORD`, and `DEV_USER_ID` set to empty (the server no longer reads it either). Only the rows marked **mocked** fake a response; everything else hits the real API.

| Suite                                  | Checks | Result | Notes                                                                                                                   |
| -------------------------------------- | ------ | ------ | ----------------------------------------------------------------------------------------------------------------------- |
| Original 67 AppShell checks (adapted)  | 67     | Pass   | Same assertions as Round 1; signed in as `dana.k` through `/login`. Adaptations below                                   |
| Logout response handling               | 35     | Pass   | `204` and `401` real; `200` JSON, `200` empty, `202`, `500` and network failure **mocked**; retry after failure is real |
| Logout negative control                | 9      | Fail   | Expected: same suite with `expectedStatus` removed. The 9 unexpected-2xx checks fail (user sent to `/login`), 26 pass   |
| Round 2 integration checks (unchanged) | 27     | Pass   | Same script, only the ports differ                                                                                      |
| User context (manual)                  | 1      | Pass   | Same temporary probe as Round 1 (reverted): `dana.k` reaches child pages; 0 `/api/auth/me` calls on client navigation   |
| Server tests (`npm test`)              | 10     | Pass   | Run in the isolated stack's server container                                                                            |

Also clean: `npm run lint` and `npm run format:check` at the root; `lint`, `typecheck` and `build` in `client/`; `lint` and `typecheck` in `server/`.

### Logout response handling

| Response                        | Source | Result                                                                                                        |
| ------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------- |
| `204`                           | real   | Button disabled while waiting, `/login`, no error, `sid` cleared, old `sid` gets `401`, Back stays signed out |
| `401` (session ended elsewhere) | real   | `/login`                                                                                                      |
| `200` JSON, `200` empty, `202`  | mocked | Error shown, URL unchanged, shell still shown, button enabled again, real session still valid                 |
| `500`                           | mocked | Same as above                                                                                                 |
| Network failure (aborted)       | mocked | Same as above; a second click then gets the real `204` and goes to `/login`                                   |

### How the original 67 checks were adapted

All 67 assertions are kept as they were. What changed is how the browser gets signed in or out, and where the logout failure comes from:

1. **Sign-in:** Round 1 was always signed in through `DEV_USER_ID`. Now the script logs in as `dana.k` on `/login` after the two public-page checks, which therefore run signed out.
2. **Signed-out guard (5 checks):** Round 1 stubbed `/api/auth/me` with a `401`. Now a fresh browser context with no `sid` cookie gets a real `401`. No stub is left in this group.
3. **Logout failure (5 checks): reproduced with a mocked failure, not the real one.** Round 1 saw a real `404` because the logout endpoint was not merged yet. The endpoint now exists and answers `204`, so that real `404` can no longer happen. The same five assertions (POST sent, button disabled while waiting, message shown, URL unchanged, button enabled again) now run against a **mocked** `404`. The real failure paths are covered by the `401` check above.

Info, not an assertion: the font check now sees 20 font requests instead of 18, because the login page now loads before the shell; all of them still come from the app.

Observed again, not part of CMP-8: `/admin` still shows React Router's "404 Not Found" screen, and an admin session that opens `/overview` still gets the customer AppShell with Overview highlighted (see `specs/app-shell.md`, Open questions 2).

### Support integration (PR #10, not merged)

Checked read-only with `git merge-tree --write-tree feat/cmp-8-app-shell origin/feat/cmp-20`, without merging:

- `client/src/router.tsx`: conflict. PR #10 mounts `SupportPage` directly under `RequireAuth`, so on its own it would show Support without the AppShell. Resolve by keeping the AppShell children and replacing the Support `ComingSoon` with `<SupportPage />`.
- `client/src/constants.ts`: `ROUTES` merges **without a conflict but with `support` twice** (PR #10 adds it after `login`, CMP-8 after `overview`). TypeScript rejects the duplicate key, so the build would fail until one is removed. `API` conflicts: keep both `logout` and the ticket paths.
- `client/src/theme.css`: merges cleanly (the two branches add different variables).
- Layout fit: `SupportPage` renders its own `<main>` with its own padding, as the AppShell expects; the "New ticket" `<dialog>` uses `showModal()`, so the content area's scrolling does not clip it.

## Update for CMP-10 (Dashboard on `/overview`)

CMP-10 replaces the Overview placeholder with the real Dashboard, so the two assertions that expected "Overview: coming soon" were updated in the scripts below; nothing else changed:

- `appshell-67.mjs`: on `/overview`, the page must be the Dashboard (`main.dashboard`, no `main.coming-soon`) with the heading "Good morning|afternoon|evening, Dana". The other four routes still expect their exact "coming soon" heading.
- `integration-27.mjs`: "Overview is current and shows the Dashboard", with the same Dashboard and heading conditions, instead of "shows ComingSoon".

Results on `feat/cmp-10-dashboard-integration`: see `specs/dashboard-verification.md`.

Since Round 3, admin/customer route separation was coordinated with Almog and is intentionally unchanged, and the Support integration was coordinated with Noam (see `specs/dashboard.md`, Coordination).

## How to reproduce

1. Start an isolated stack. The separate project name gives it its own database volume, so your normal `docker compose up` data is not touched. Use a `.env` copied from `.env.example`, with any test `SEED_USER_PASSWORD` and `DEV_USER_ID` absent:

   ```bash
   cp -n .env.example .env
   docker compose -p cmp8-test up -d --build --wait
   ```

2. Install Playwright in a throwaway folder outside the repo:

   ```bash
   mkdir -p /tmp/appshell-check && cd /tmp/appshell-check
   npm init -y && npm install playwright && npx playwright install chromium
   ```

3. Save the scripts in this file there (`appshell-67.mjs`, `logout-scenarios.mjs` and `integration-27.mjs`) and run each one with the stack's URLs and seed password. Each prints one `PASS`/`FAIL` line per check and exits with `1` if any check fails:

   ```bash
   export APP=http://localhost:<CLIENT_PORT> API=http://localhost:<PORT> PW=<SEED_USER_PASSWORD>
   node appshell-67.mjs && node logout-scenarios.mjs && node integration-27.mjs
   ```

4. Stop the stack and remove only its own volume:

   ```bash
   docker compose -p cmp8-test down -v
   ```

### Manual check: user context forwarding

The placeholder pages do not read the user, so this was checked by a temporary edit (then reverted): in `ComingSoon.tsx` call `useOutletContext<User>()` and render it into a `data-probe` attribute on the `<h1>`. Opening `/overview` and `/profile` showed `{"id":100245,"username":"dana.k","displayName":"Dana Katz","role":"customer"}`, the same as `GET /api/auth/me`. Clicking between pages made no `/api/auth/me` request. A full load makes 2, both from `RequireAuth`, because React StrictMode runs effects twice in development. Same result in Round 1 and Round 3.

### Script: `appshell-67.mjs`

```js
// The original 67 CMP-8 AppShell checks, adapted to real session login (no DEV_USER_ID).
// Assertions are unchanged; only how the user is signed in / out and the logout failure source differ.
import { chromium } from 'playwright';

const BASE = process.env.APP ?? 'http://localhost:5883';
const PW = process.env.PW;
const USER = 'dana.k';
const NOTICE =
  'Bastion Bank is a fictional training app for a security course. Never enter real credentials.';
// The Dashboard's heading for the signed-in user (it depends on the local hour).
const GREETING = /^Good (morning|afternoon|evening), Dana$/;
const LINKS = [
  ['/overview', 'Overview'],
  ['/transfer', 'Transfer money'],
  ['/transactions', 'Transactions'],
  ['/support', 'Support'],
  ['/profile', 'Profile & security'],
];

let failures = 0;
let total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();

const externalRequests = [];
const fontRequests = [];
page.on('request', (r) => {
  const url = new URL(r.url());
  if (url.hostname !== 'localhost') externalRequests.push(r.url());
  if (r.resourceType() === 'font') fontRequests.push(r.url());
});
await page.route(
  (url) => url.hostname !== 'localhost',
  (route) => route.abort(),
);

// --- Public routes stay outside the AppShell (signed out, real server) ---
for (const path of ['/', '/login']) {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
  const hasShell = await page.locator('nav[aria-label="Main"]').count();
  check(`public ${path} renders without AppShell`, hasShell === 0);
}

// ADAPTED: real login instead of DEV_USER_ID.
await page.goto(BASE + '/login');
await page.fill('#username', USER);
await page.fill('#password', PW);
await page.click('button[type=submit]');
await page.waitForURL(BASE + '/overview');

// --- Each customer route, opened directly (same as a refresh) ---
for (const [path, label] of LINKS) {
  await page.goto(BASE + path);
  await page.locator('nav[aria-label="Main"]').waitFor();
  const notice = (await page.locator('.app-shell__notice').textContent())?.replace(/\s+/g, ' ');
  check(`${path}: exact training notice`, notice === NOTICE, notice);
  const linkTexts = await page.locator('nav[aria-label="Main"] a').allTextContents();
  check(
    `${path}: 5 links in design order`,
    JSON.stringify(linkTexts) === JSON.stringify(LINKS.map((l) => l[1])),
  );
  const current = await page.locator('[aria-current="page"]').allTextContents();
  check(
    `${path}: only "${label}" has aria-current=page`,
    current.length === 1 && current[0] === label,
    current.join(','),
  );
  const heading = await page.locator('main h1').textContent();
  const mains = await page.locator('main').count();
  check(`${path}: exactly one <main> landmark`, mains === 1, `${mains}`);
  if (path === '/overview') {
    // Since CMP-10 the real Dashboard replaces the Overview placeholder.
    const isDashboard =
      (await page.locator('main.dashboard').count()) === 1 &&
      (await page.locator('main.coming-soon').count()) === 0;
    check(
      `${path}: Dashboard page, not the placeholder`,
      isDashboard && GREETING.test(heading ?? ''),
      heading,
    );
  } else {
    check(`${path}: ComingSoon placeholder`, heading === `${label}: coming soon`, heading);
  }
}

// --- Client-side navigation: no full reload ---
await page.goto(BASE + '/overview');
await page.locator('nav[aria-label="Main"]').waitFor();
await page.evaluate(() => (window.__noReload = true));
for (const [path, label] of LINKS) {
  await page.getByRole('link', { name: label, exact: true }).click();
  await page.waitForURL(BASE + path);
  await page.locator(`[aria-current="page"]:text-is("${label}")`).waitFor();
  const stillSame = await page.evaluate(() => window.__noReload === true);
  const current = await page.locator('[aria-current="page"]').allTextContents();
  check(
    `click "${label}" → ${path} without reload, highlighted`,
    stillSame && current.length === 1 && current[0] === label,
  );
}

// --- Layout and styling ---
await page.goto(BASE + '/transactions');
await page.locator('nav[aria-label="Main"]').waitFor();
await page.evaluate(() => document.fonts.ready);
const styles = await page.evaluate(() => {
  const css = (sel) => getComputedStyle(document.querySelector(sel));
  const box = (sel) => document.querySelector(sel).getBoundingClientRect();
  const root = getComputedStyle(document.documentElement);
  const active = document.querySelector('[aria-current="page"]');
  const logout = [...document.querySelectorAll('nav button')].find(
    (b) => b.textContent === 'Log out',
  );
  return {
    primary: root.getPropertyValue('--color-primary').trim(),
    sidebarBg: css('.app-shell__sidebar').backgroundColor,
    sidebarWidth: box('.app-shell__sidebar').width,
    sidebarTop: box('.app-shell__sidebar').top,
    sidebarBottom: box('.app-shell__sidebar').bottom,
    noticeBg: css('.app-shell__notice').backgroundColor,
    noticeColor: css('.app-shell__notice').color,
    noticeHeight: box('.app-shell__notice').height,
    noticeWidth: box('.app-shell__notice').width,
    noticeAlign: css('.app-shell__notice').justifyContent,
    activeBg: getComputedStyle(active).backgroundColor,
    activeColor: getComputedStyle(active).color,
    activeRadius: getComputedStyle(active).borderRadius,
    linkColor: css('nav a:not([aria-current])').color,
    linkHeight: box('nav a').height,
    contentBg: css('.app-shell__content').backgroundColor,
    contentPadding: css('.app-shell__content').padding,
    comingSoonPadding: css('main.coming-soon').padding,
    bodyFont: getComputedStyle(document.body).fontFamily,
    logoFont: css('.app-shell__logo').fontFamily,
    headingFont: css('main h1').fontFamily,
    logoSvg: !!document.querySelector('.app-shell__logo svg'),
    logoutBottomGap: box('.app-shell__sidebar').bottom - logout.getBoundingClientRect().bottom,
    interLoaded:
      document.fonts.check('16px "Inter Variable"') &&
      [...document.fonts].some((f) => f.family.includes('Inter') && f.status === 'loaded'),
    groteskLoaded: [...document.fonts].some(
      (f) => f.family.includes('Space Grotesk') && f.status === 'loaded',
    ),
    viewportHeight: window.innerHeight,
  };
});
check('primary is #0E7C66', styles.primary.toLowerCase() === '#0e7c66');
check('sidebar bg #0B2E2A', styles.sidebarBg === 'rgb(11, 46, 42)');
check('sidebar 240px wide', styles.sidebarWidth === 240);
check(
  'sidebar starts under 32px notice, full height',
  styles.sidebarTop === 32 && styles.sidebarBottom === styles.viewportHeight,
);
check(
  'notice full width, 32px, centered, #FDF3C6/#5D390D',
  styles.noticeWidth === 1440 &&
    styles.noticeHeight === 32 &&
    styles.noticeAlign === 'center' &&
    styles.noticeBg === 'rgb(253, 243, 198)' &&
    styles.noticeColor === 'rgb(93, 57, 13)',
);
check(
  'active link #14453E bg, white text, 8px radius',
  styles.activeBg === 'rgb(20, 69, 62)' &&
    styles.activeColor === 'rgb(255, 255, 255)' &&
    styles.activeRadius === '8px',
);
check(
  'other links #CEE1DE, 43px high',
  styles.linkColor === 'rgb(206, 225, 222)' && styles.linkHeight === 43,
);
check('content bg #F4F7F8', styles.contentBg === 'rgb(244, 247, 248)');
check(
  'padding only once: wrapper 0, ComingSoon <main> 32px',
  styles.contentPadding === '0px' && styles.comingSoonPadding === '32px',
  `${styles.contentPadding} / ${styles.comingSoonPadding}`,
);
check('body uses Inter', styles.bodyFont.startsWith('"Inter Variable"'));
check(
  'logo and headings use Space Grotesk',
  styles.logoFont.startsWith('"Space Grotesk Variable"') &&
    styles.headingFont.startsWith('"Space Grotesk Variable"'),
);
check('logo has inline SVG shield', styles.logoSvg);
check(
  '"Log out" pinned to sidebar bottom',
  styles.logoutBottomGap === 24,
  `gap ${styles.logoutBottomGap}px = sidebar padding`,
);
check('both fonts loaded with internet blocked', styles.interLoaded && styles.groteskLoaded);
check(
  'font files served by the app (localhost)',
  fontRequests.length > 0 && fontRequests.every((u) => u.startsWith(BASE)),
  `${fontRequests.length} font requests`,
);
check('no request left localhost', externalRequests.length === 0, externalRequests.join(','));

// --- Content scrolls on its own; sidebar stays in place ---
const scroll = await page.evaluate(() => {
  const main = document.querySelector('.app-shell__content');
  const filler = document.createElement('div');
  filler.style.height = '3000px';
  main.appendChild(filler);
  main.scrollTop = 1000;
  const result = {
    mainScrollTop: main.scrollTop,
    windowScrollY: window.scrollY,
    sidebarTop: document.querySelector('.app-shell__sidebar').getBoundingClientRect().top,
    noticeTop: document.querySelector('.app-shell__notice').getBoundingClientRect().top,
  };
  filler.remove();
  return result;
});
check(
  'content scrolls, window and sidebar do not',
  scroll.mainScrollTop === 1000 &&
    scroll.windowScrollY === 0 &&
    scroll.sidebarTop === 32 &&
    scroll.noticeTop === 0,
  JSON.stringify(scroll),
);

const wide = await page.evaluate(() => {
  const content = document.querySelector('.app-shell__content');
  const table = document.createElement('div');
  table.style.width = '4000px';
  table.style.height = '10px';
  content.appendChild(table);
  const result = {
    pageScrollWidth: document.documentElement.scrollWidth,
    contentWidth: content.getBoundingClientRect().width,
    contentScrollsSideways: content.scrollWidth > content.clientWidth,
    sidebarWidth: document.querySelector('.app-shell__sidebar').getBoundingClientRect().width,
  };
  table.remove();
  return result;
});
check(
  '4000px-wide content scrolls inside the content area, layout stays 1440px',
  wide.pageScrollWidth === 1440 &&
    wide.contentWidth === 1200 &&
    wide.contentScrollsSideways &&
    wide.sidebarWidth === 240,
  JSON.stringify(wide),
);

// --- Keyboard focus ring on sidebar links and "Log out" ---
await page.goto(BASE + '/overview');
await page.locator('nav[aria-label="Main"]').waitFor();
const focusable = [...LINKS.map((l) => l[1]), 'Log out'];
const rings = [];
for (let i = 0; i < 30 && rings.length < focusable.length; i++) {
  await page.keyboard.press('Tab');
  const info = await page.evaluate(() => {
    const el = document.activeElement;
    const cs = getComputedStyle(el);
    return {
      text: el.textContent,
      outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`,
    };
  });
  if (focusable.includes(info.text) && !rings.some((r) => r.text === info.text)) rings.push(info);
}
for (const name of focusable) {
  const r = rings.find((x) => x.text === name);
  check(
    `Tab focus ring on "${name}"`,
    r?.outline === 'solid 2px rgb(255, 255, 255)',
    r?.outline ?? 'never focused',
  );
}
await page.getByRole('link', { name: 'Support', exact: true }).click();
const mouseOutline = await page.evaluate(
  () => getComputedStyle(document.activeElement).outlineStyle,
);
check('no focus ring after a mouse click', mouseOutline === 'none', mouseOutline);

// --- Signed-out users never see the shell ---
// ADAPTED: a fresh context with no sid cookie gets a real 401 from /api/auth/me (no stub).
const guardContext = await browser.newContext();
const guardPage = await guardContext.newPage();
for (const [path] of LINKS) {
  await guardPage.goto(BASE + path);
  await guardPage.waitForURL(BASE + '/login');
  check(
    `signed out: ${path} → /login, no shell`,
    (await guardPage.locator('nav[aria-label="Main"]').count()) === 0,
  );
}
await guardContext.close();

// --- Logout failure ---
// ADAPTED: the endpoint now exists and answers 204, so the original real 404 is mocked
// (same status, delayed so the disabled state can be seen). The request never reaches the server.
await page.goto(BASE + '/support');
await page.locator('nav[aria-label="Main"]').waitFor();
let logoutRequest = null;
await page.route('**/api/auth/logout', async (route) => {
  logoutRequest = { method: route.request().method() };
  await new Promise((r) => setTimeout(r, 500));
  await route.fulfill({
    status: 404,
    contentType: 'application/json',
    body: '{"error":"Not found"}',
  });
});
const logoutResponse = page.waitForResponse('**/api/auth/logout');
await page.getByRole('button', { name: 'Log out' }).click();
const disabledDuringRequest = await page.getByRole('button', { name: 'Log out' }).isDisabled();
const response = await logoutResponse;
await page.getByRole('alert').waitFor();
check('logout sends POST /api/auth/logout', logoutRequest?.method === 'POST');
check('button disabled while waiting', disabledDuringRequest);
check(
  `[mocked] server answered ${response.status()} → error shown`,
  (await page.getByRole('alert').textContent()) === 'Could not log out. Try again.',
);
check('stays on same page after failed logout', page.url() === BASE + '/support');
check(
  'button enabled again after failure',
  await page.getByRole('button', { name: 'Log out' }).isEnabled(),
);
await page.unroute('**/api/auth/logout');

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures === 0 ? 0 : 1);
```

### Script: `logout-scenarios.mjs`

```js
// CMP-8 logout response handling: only 204 (and 401 = already logged out) may leave the page.
// Real server for 204 and 401; mocked responses for unexpected 2xx, 500 and network failure.
import { chromium } from 'playwright';

const APP = process.env.APP ?? 'http://localhost:5883';
const API = process.env.API ?? 'http://localhost:3810';
const PW = process.env.PW;
const ERROR_TEXT = 'Could not log out. Try again.';

let total = 0;
let failures = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch();

async function signedInPage(user = 'dana.k') {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(APP + '/login');
  await page.fill('#username', user);
  await page.fill('#password', PW);
  await page.click('button[type=submit]');
  await page.waitForURL(APP + '/overview');
  await page.locator('.app-shell').waitFor();
  // Leave Overview so "stays on the same page" is not trivially the landing page.
  await page.getByRole('link', { name: 'Transactions', exact: true }).click();
  await page.waitForURL(APP + '/transactions');
  return { ctx, page };
}
const meStatus = (page) =>
  page.evaluate(
    (a) => fetch(a + '/api/auth/me', { credentials: 'include' }).then((r) => r.status),
    API,
  );
const logoutButton = (page) => page.getByRole('button', { name: 'Log out' });

// A failed or unconfirmed logout: message shown, URL unchanged, shell still there,
// button usable again, and the real session still valid.
async function expectStays(label, fulfil) {
  const { ctx, page } = await signedInPage();
  let seen = null;
  await page.route('**/api/auth/logout', async (route) => {
    seen = route.request().method();
    await new Promise((r) => setTimeout(r, 300));
    await fulfil(route);
  });
  await logoutButton(page).click();
  const disabled = await logoutButton(page).isDisabled();
  // Wait for either outcome, so a wrong navigation is reported as FAIL instead of a timeout.
  await Promise.race([
    page.getByRole('alert').waitFor({ timeout: 5000 }),
    page.waitForURL(APP + '/login', { timeout: 5000 }),
  ]).catch(() => {});
  await page.waitForTimeout(300); // give any wrong navigation time to happen
  const alerts = page.getByRole('alert');
  const alertText = (await alerts.count()) === 1 ? await alerts.textContent() : null;
  check(`${label}: POST sent, button disabled while waiting`, seen === 'POST' && disabled);
  check(`${label}: error message shown`, alertText === ERROR_TEXT, alertText ?? 'no message');
  check(
    `${label}: no navigation, shell still shown`,
    page.url() === APP + '/transactions' && (await page.locator('.app-shell').count()) === 1,
    page.url(),
  );
  check(
    `${label}: button enabled again`,
    (await logoutButton(page).count()) === 1 && (await logoutButton(page).isEnabled()),
  );
  check(`${label}: real session still valid`, (await meStatus(page)) === 200);
  await page.unroute('**/api/auth/logout');
  return { ctx, page };
}

// 1. 204 (real): the only success.
{
  const { ctx, page } = await signedInPage();
  const sid = (await ctx.cookies(API)).find((c) => c.name === 'sid');
  await page.route('**/api/auth/logout', async (route) => {
    await new Promise((r) => setTimeout(r, 300));
    await route.continue(); // real server
  });
  const respP = page.waitForResponse('**/api/auth/logout');
  await logoutButton(page).click();
  const disabled = await logoutButton(page).isDisabled();
  const resp = await respP;
  await page.waitForURL(APP + '/login');
  check('204 real: POST answered 204', resp.status() === 204 && resp.request().method() === 'POST');
  check('204 real: button disabled while waiting', disabled);
  check('204 real: lands on /login, no shell', (await page.locator('.app-shell').count()) === 0);
  check('204 real: no error message', (await page.getByRole('alert').count()) === 0);
  check('204 real: sid cookie cleared', !(await ctx.cookies(API)).some((c) => c.name === 'sid'));
  await ctx.addCookies([sid]);
  check('204 real: old sid now gets 401', (await meStatus(page)) === 401);
  await ctx.clearCookies();
  await page.goBack();
  await page.waitForURL(APP + '/login');
  check(
    '204 real: Back does not show a signed-in page',
    (await page.locator('.app-shell').count()) === 0,
  );
  await ctx.close();
}

// 2. 401 (real): session already ended elsewhere -> treated as logged out.
{
  const { ctx, page } = await signedInPage('maya.c');
  const dead = (await ctx.cookies(API)).find((c) => c.name === 'sid');
  await page.evaluate(
    (a) => fetch(a + '/api/auth/logout', { method: 'POST', credentials: 'include' }),
    API,
  );
  await ctx.addCookies([dead]);
  const respP = page.waitForResponse('**/api/auth/logout');
  await logoutButton(page).click();
  const resp = await respP;
  await page.waitForURL(APP + '/login');
  check('401 real: server answered 401', resp.status() === 401);
  check('401 real: goes to /login, no shell', (await page.locator('.app-shell').count()) === 0);
  await ctx.close();
}

// 3. Unexpected 2xx (mocked): must NOT count as logged out.
for (const [label, fulfil] of [
  [
    '200 JSON (mocked)',
    (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"data":null}' }),
  ],
  ['200 empty body (mocked)', (r) => r.fulfill({ status: 200, body: '' })],
  [
    '202 (mocked)',
    (r) => r.fulfill({ status: 202, contentType: 'application/json', body: '{"data":{}}' }),
  ],
]) {
  const { ctx } = await expectStays(label, fulfil);
  await ctx.close();
}

// 4. 500 (mocked).
{
  const { ctx } = await expectStays('500 (mocked)', (r) =>
    r.fulfill({
      status: 500,
      contentType: 'application/json',
      body: '{"error":"Something went wrong"}',
    }),
  );
  await ctx.close();
}

// 5. Network failure (aborted request), then retry against the real server succeeds.
{
  const { ctx, page } = await expectStays('network failure', (r) => r.abort('failed'));
  const respP = page.waitForResponse('**/api/auth/logout');
  await logoutButton(page).click();
  const resp = await respP;
  await page.waitForURL(APP + '/login');
  check('retry after failure: real 204 then /login', resp.status() === 204);
  await ctx.close();
}

await browser.close();
console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
```
