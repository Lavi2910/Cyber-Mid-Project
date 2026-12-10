# Verification: AppShell (CMP-8)

- **Spec:** `specs/app-shell.md` (status still Draft, see its review note)
- **Branch:** `feat/cmp-8-app-shell`, uncommitted working tree
- **Run on:** 2026-12-10, macOS, Docker Compose, Playwright headless Chromium at 1440×900

This records how the AppShell was checked in a real browser, so reviewers can repeat it without anyone's scratch files. Playwright is **not** a project dependency; it is installed in a throwaway folder only for this check.

## Results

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

**Total: 67 automated checks passed, 0 failed** (exit code 0). The user-context row is a manual check and is not counted.

### Not verified

- ~~**Successful logout**~~: verified with real login in the integration round below.
- **Deeper paths** such as `/transactions/123` keeping the link highlighted. `NavLink` does this by default, but no deeper route exists yet to open.

### About `min-width: 0` on the content area

Because the content area already has `overflow-y: auto`, its automatic minimum width is already 0, so wide content does not stretch the layout even without the rule. `min-width: 0` keeps it that way if the overflow setting ever changes: with `overflow: visible` the column stayed 1200px wide with the rule and grew to 4000px without it.

## Integration round with real login (merge of `main`, 2026-12-10)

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

**Total: 27 checks passed, 0 failed.** The first round's script above used `DEV_USER_ID`, which no longer exists, so it was not re-run; its layout, color, font, scroll and focus checks do not depend on auth and the merge did not change the AppShell's CSS or markup.

Observed, not part of CMP-8 (see `specs/app-shell.md`, Out of scope):

- `/admin` has no page yet (slice D), so after admin login React Router shows its default "404 Not Found" error screen.
- An admin session that opens `/overview` gets the customer AppShell, because `RequireAuth` only checks that someone is logged in. The server still decides what each API call returns.

Script (run like the first one, with `PW` set to the stack's `SEED_USER_PASSWORD`, client on port 5873 and API on 3800):

```js
// Real-API browser checks for CMP-8 AppShell after merging slice A's login.
import { chromium } from 'playwright';
const APP = 'http://localhost:5873',
  API = 'http://localhost:3800';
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
    'Overview is current and shows ComingSoon',
    JSON.stringify(s.current) === '["Overview"]' && /Overview/.test(s.h1 ?? ''),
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

## How to reproduce

1. Start an isolated stack. The separate project name gives it its own database volume, so your normal `docker compose up` data is not touched:

   ```bash
   cp -n .env.example .env   # first round only: it used DEV_USER_ID, removed since; see the integration round
   docker compose -p cmp8-test up -d --build --wait
   ```

2. Install Playwright in a throwaway folder outside the repo:

   ```bash
   mkdir -p /tmp/appshell-check && cd /tmp/appshell-check
   npm init -y && npm install playwright && npx playwright install chromium
   ```

3. Save the script below as `/tmp/appshell-check/appshell-test.mjs` and run it with `node appshell-test.mjs`. It prints one `PASS`/`FAIL` line per check and exits with `1` if any check fails.

4. Stop the stack and remove only its own volume:

   ```bash
   docker compose -p cmp8-test down -v
   ```

### Manual check: user context forwarding

The placeholder pages do not read the user, so this was checked by a temporary edit (then reverted): in `ComingSoon.tsx` call `useOutletContext<User>()` and render it into a `data-probe` attribute on the `<h1>`. Opening `/overview` and `/profile` showed `{"id":100245,"username":"dana.k","displayName":"Dana Katz","role":"customer"}`, the same as `GET /api/auth/me`. Clicking between pages made no `/api/auth/me` request. A full load makes 2, both from `RequireAuth`, because React StrictMode runs effects twice in development.

### Script

```js
// Browser acceptance checks for CMP-8 AppShell against the real isolated Docker stack.
import { chromium } from 'playwright';

const BASE = 'http://localhost:5173';
const NOTICE =
  'Bastion Bank is a fictional training app for a security course. Never enter real credentials.';
const LINKS = [
  ['/overview', 'Overview'],
  ['/transfer', 'Transfer money'],
  ['/transactions', 'Transactions'],
  ['/support', 'Support'],
  ['/profile', 'Profile & security'],
];

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

// Record every request host, to prove fonts come from the app and not the internet.
const externalRequests = [];
const fontRequests = [];
page.on('request', (r) => {
  const url = new URL(r.url());
  if (url.hostname !== 'localhost') externalRequests.push(r.url());
  if (r.resourceType() === 'font') fontRequests.push(r.url());
});
// Offline: abort anything that is not localhost.
await page.route(
  (url) => url.hostname !== 'localhost',
  (route) => route.abort(),
);

// --- Public routes stay outside the AppShell ---
for (const path of ['/', '/login']) {
  await page.goto(BASE + path);
  await page.waitForLoadState('networkidle');
  const hasShell = await page.locator('nav[aria-label="Main"]').count();
  check(`public ${path} renders without AppShell`, hasShell === 0);
}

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
  check(`${path}: ComingSoon placeholder`, heading === `${label}: coming soon`, heading);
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
console.log(JSON.stringify(styles));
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

// --- A very wide page (like a big table) must not widen the layout ---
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
let ringOk = true;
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
  const ok = r?.outline === 'solid 2px rgb(255, 255, 255)';
  if (!ok) ringOk = false;
  check(`Tab focus ring on "${name}"`, ok, r?.outline ?? 'never focused');
}
await page.getByRole('link', { name: 'Support', exact: true }).click();
const mouseOutline = await page.evaluate(
  () => getComputedStyle(document.activeElement).outlineStyle,
);
check('no focus ring after a mouse click', mouseOutline === 'none', mouseOutline);

// --- Signed-out users never see the shell (test-only 401 from /auth/me) ---
const guardPage = await browser.newPage();
await guardPage.route('**/api/auth/me', (r) =>
  r.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"Not logged in"}' }),
);
for (const [path] of LINKS) {
  await guardPage.goto(BASE + path);
  await guardPage.waitForURL(BASE + '/login');
  check(
    `signed out: ${path} → /login, no shell`,
    (await guardPage.locator('nav[aria-label="Main"]').count()) === 0,
  );
}
await guardPage.close();

// --- Logout failure against the REAL server (endpoint not merged → 404) ---
await page.goto(BASE + '/support');
await page.locator('nav[aria-label="Main"]').waitFor();
// Hold the real request briefly so the disabled state can be observed; it still reaches the real server.
let logoutRequest = null;
await page.route('**/api/auth/logout', async (route) => {
  logoutRequest = { method: route.request().method() };
  await new Promise((r) => setTimeout(r, 500));
  await route.continue();
});
const logoutResponse = page.waitForResponse('**/api/auth/logout');
await page.getByRole('button', { name: 'Log out' }).click();
const disabledDuringRequest = await page.getByRole('button', { name: 'Log out' }).isDisabled();
const response = await logoutResponse;
await page.getByRole('alert').waitFor();
check('logout sends POST /api/auth/logout', logoutRequest?.method === 'POST');
check('button disabled while waiting', disabledDuringRequest);
check(
  `real server answered ${response.status()} → error shown`,
  (await page.getByRole('alert').textContent()) === 'Could not log out. Try again.',
);
check('stays on same page after failed logout', page.url() === BASE + '/support');
check(
  'button enabled again after failure',
  await page.getByRole('button', { name: 'Log out' }).isEnabled(),
);
await page.unroute('**/api/auth/logout');

await browser.close();
console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
```
