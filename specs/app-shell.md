# Spec: AppShell (sidebar layout and theme)

- **Owner:** Adi (slice B)
- **Status:** Draft
- **Jira:** CMP-8

> **Review note (2026-12-10):** Adi (spec owner) authorized building CMP-8 before formal team approval, the same way CMP-14 and CMP-20 were built. The status stays **Draft** until the team approves this spec on PR #22. (The spec was first proposed alone on PR #3, which was closed when PR #22 brought the spec and its implementation together.)
>
> **Review note (2026-12-22):** Adds responsive mobile navigation (see "Mobile layout"). Adi (spec owner) authorized building it before formal team approval. The desktop sidebar is unchanged. The status stays **Draft** until the team approves it.

## Goal

Every signed-in customer page shares one layout: a dark sidebar with the Bastion Bank logo and the main links, and a content area where each slice shows its page. On narrow screens (768px wide or less) the sidebar is replaced by a compact top header and a bottom navigation bar, so every page can be used on a phone. The same change adds the shared theme (colors and fonts) that every page uses.

## Out of scope

- The pages inside the shell. Each slice builds its own page and replaces its "Coming soon" placeholder.
- Login page and public Home (slice A). They do not use the AppShell.
- Admin pages. They get their own layout (slice D).
- Checking login itself. The server protects data with `requireAuth`, and slice A owns the protected-route mechanism; the shell does not call `/api/auth/me` on its own (see "Integration with slice A").
- Showing the user's name in the sidebar (the design does not have it).
- A collapsible or hamburger sidebar, a separate tablet layout (above 768px the desktop sidebar is shown), and a "page not found" screen.
- Making each page's own content responsive. Pages keep their own breakpoints and paddings (for example the Dashboard and Transfer pages); the shell only provides the mobile navigation and keeps it from covering the content.
- The admin layout (slice D) and the public pages (slice A) on mobile. They do not use the AppShell.
- Badges or counts on navigation items, swipe gestures, and installing the app (PWA).
- Any backend, API or database change, and any new library. The icons are inline SVG.

## API

No new endpoints. The mobile layout calls no API of its own.

- "Log out" calls slice A's `POST /api/auth/logout` through `client/src/lib/api.ts`, with `expectedStatus: 204` (see UI, Files) so that only `204` counts as success.

## Database

None.

## Integration with slice A

- **Reuse, don't duplicate.** If the client skeleton already has a router file, a constants file or a theme/global CSS file, the AppShell extends those files instead of creating new ones. The file names in this spec are the defaults used only when the skeleton has no such file.
- **Protected routes.** The AppShell layout route is placed inside slice A's protected-route mechanism (whatever guard the skeleton provides around signed-in pages). Signed-out users are handled by that guard, not by the AppShell.
- **Logout.** The "Log out" button uses slice A's `POST /api/auth/logout` (merged with real login; `requireAuth` reads the `sid` session cookie and the `DEV_USER_ID` fallback is gone). The endpoint itself runs behind `requireAuth`, so a session that already expired or was ended elsewhere gets `401`; the shell treats that as "already logged out" (see Behavior).

## Libraries

Added in the implementation PR, each with a row in the Libraries table of `AGENTS.md`:

| Library                              | Why                                                             |
| ------------------------------------ | --------------------------------------------------------------- |
| `react-router`                       | Client-side routing, and `NavLink` to highlight the active link |
| `@fontsource-variable/inter`         | Inter font bundled with the app, works offline                  |
| `@fontsource-variable/space-grotesk` | Space Grotesk font bundled with the app, works offline          |

If the skeleton already added `react-router`, it is reused, not added again.

## Theme

`client/src/theme.css` (or the skeleton's existing theme/global CSS file) holds the shared CSS variables and loads the two fonts. Every page uses these variables; no page hardcodes a color or a font. Teammates add new variables here when their page needs one.

Values were measured from the design PDF (pages 3–7, rendered in sRGB at 1440 px width).

The mobile layout adds **no theme variables**: its colors, fonts, radius and spacing reuse the variables below and the shared `--space-*` scale. Its fixed sizes (bar and header heights, the 768px breakpoint) live in `app-shell.css`, like the sidebar's link height. CSS variables cannot be used in a media query, so the breakpoint is written there once.

| Variable                      | Value                                  | Use                                  |
| ----------------------------- | -------------------------------------- | ------------------------------------ |
| `--color-primary`             | `#0E7C66`                              | Buttons, links, logo shield          |
| `--color-sidebar`             | `#0B2E2A`                              | Sidebar background                   |
| `--color-sidebar-active`      | `#14453E`                              | Background of the active link        |
| `--color-sidebar-text`        | `#CEE1DE`                              | Sidebar links and "Log out"          |
| `--color-sidebar-text-active` | `#FFFFFF`                              | Active link and logo text            |
| `--color-page-bg`             | `#F4F7F8`                              | Content area background              |
| `--font-body`                 | `'Inter Variable', sans-serif`         | Body text, sidebar links             |
| `--font-heading`              | `'Space Grotesk Variable', sans-serif` | Logo, page headings, amounts         |
| `--sidebar-width`             | `240px`                                | Sidebar width                        |
| `--radius`                    | `8px`                                  | Rounded corners (active link, cards) |

## Routes

Paths live in `client/src/constants.ts` (or the skeleton's existing constants file) as `ROUTES`, so the sidebar and every page link to the same place.

| Sidebar item       | Mobile label | Path            | Page owner |
| ------------------ | ------------ | --------------- | ---------- |
| Overview           | Overview     | `/overview`     | Adi (B)    |
| Transfer money     | Transfer     | `/transfer`     | Adi (B)    |
| Savings            | Savings      | `/savings`      | Noam + Adi |
| Transactions       | Activity     | `/transactions` | Leon (C)   |
| Support            | Support      | `/support`      | Noam (D)   |
| Profile & security | Profile      | `/profile`      | Leon (C)   |

All six are child routes of the AppShell layout route. API paths stay under `/api`, so they never clash with these.

`/support` stays the customer Support route. Noam's real `SupportPage` (PR #10, merged) replaced its `ComingSoon` placeholder inside the AppShell children; it must not be mounted outside the AppShell. Likewise, CMP-10's Dashboard (PR #23) is at `/overview` and CMP-14's Transactions page (PR #27) at `/transactions`.

**Authenticated user context:** AppShell reads the authenticated
user from `RequireAuth` using `useOutletContext()` and forwards
the same user through `<Outlet context={user} />`.
This ensures that all child pages can access the authenticated
user using `useOutletContext()` without losing the context
provided by `RequireAuth`.

## UI

### Files

- `client/src/components/AppShell/AppShell.tsx`: the layout (sidebar, content area). For the mobile layout it adds one decorative inline SVG icon and one short label per link (see Routes).
- `client/src/components/AppShell/app-shell.css`: its styles, using only theme variables. The mobile layout is one `@media (max-width: 768px)` block here.
- `client/index.html` (slice A's file): the viewport meta tag gets `viewport-fit=cover`, which mobile browsers need before they report safe-area insets to CSS. This is the only change outside the AppShell folder and needs Almog's agreement (see Open questions).
- `client/src/components/ComingSoon/ComingSoon.tsx`: placeholder for pages not built yet.
- `client/src/theme.css`: shared theme (see above).
- `client/src/constants.ts`: `ROUTES` for the six customer pages (see above).
- The skeleton's router file: the AppShell layout route and its six child routes are added there.
- `client/src/lib/api.ts` (shared helper): gets one optional option, `expectedStatus`. When it is set and the server answers a different 2xx status, `api()` throws `ApiError` with that status. Without the option nothing changes, so every other call keeps its current success behavior.

If the skeleton already has a constants, theme or router file, that file is extended instead (see "Integration with slice A").

### Layout (matches design pages 3–7)

- **No banner:** the yellow training notice from the design was removed in CMP-32, together with its CSS and its `--color-notice-bg`, `--color-notice-text` and `--notice-height` variables. The sidebar and the content area start at the top of the window, with no empty space left in its place.
- **Sidebar**: left, `--sidebar-width` wide, the full height of the window, `--color-sidebar` background.
  - Logo at the top: a shield with a check mark (inline SVG, `--color-primary` fill, white check) and "Bastion Bank" in `--font-heading`, bold, about 20px, white.
  - Links in this order: Overview, Transfer money, Savings, Transactions, Support, Profile & security. Font `--font-body`, about 15px, `--color-sidebar-text`.
  - Each link is a block about 43px high with 14px side padding, 16px from the sidebar edges, 4px apart.
  - Active link: `--color-sidebar-active` background, `--radius` corners, white text.
  - "Log out" pinned to the bottom of the sidebar, same style as a link.
- **Content area**: right of the sidebar, `--color-page-bg` background, shows the page of the current path. The content scrolls; the sidebar stays in place.

### Mobile layout (768px wide or less)

The design PDF has no mobile screens, so this layout is a **Decision** built from the desktop design's colors and fonts. Above 768px nothing changes: the desktop sidebar above is shown exactly as it is now.

- **One set of elements.** The shell keeps a single `<nav aria-label="Main">` with the logo, the six links and "Log out", in the same order as on desktop. At 768px or less, CSS lays the same elements out as a top header and a bottom bar; there is no second copy of the links or of the "Log out" button, so there is only one logout state and one navigation landmark at every width. Resizing across 768px switches the layout without a reload and keeps the page's state.
- **No sidebar.** The 240px sidebar is not shown, and the content area uses the full width of the window.
- **Compact header** (top, full width, `--color-sidebar` background):
  - The logo on the left: the same shield and "Bastion Bank" in `--font-heading`, a little smaller than on desktop (about 18px).
  - "Log out" on the right: the same button, in `--color-sidebar-text`, with a visible text label.
  - The logout error message, when there is one, is shown in the header under that row, so neither bar covers it.
- **Bottom navigation bar** (fixed to the bottom, full width, `--color-sidebar` background), always visible while the page scrolls:
  - The six links in the sidebar's order, each taking an equal share of the width: a decorative icon (about 24px, `aria-hidden="true"`, drawn in `currentColor`) above its short label from the Routes table, in `--font-body`, about 12px.
  - Inactive items use `--color-sidebar-text`. The active item uses `--color-sidebar-text-active` with a `--color-sidebar-active` background and `--radius` corners around the icon and label, so it does not depend on color alone.
  - Icons: Overview a house, Transfer two opposite arrows, Activity a list, Support a speech bubble, Profile a person. Each is a small inline SVG in `AppShell.tsx`, not an icon library.
- **Touch targets:** every bar item and the "Log out" button is at least 44 × 44px, with no gap between bar items that could take a tap meant for a neighbour.
- **Safe areas:** the header adds `env(safe-area-inset-top)` above its content, the bar adds `env(safe-area-inset-bottom)` below its items, and both add the left and right insets to their side padding. Their backgrounds reach the edges of the screen, but the logo, "Log out", icons and labels stay inside the safe area (away from the notch, rounded corners and home indicator). Without insets (desktop browsers, most Android phones) these are `0`.
- **Content is never covered:** the content area is the only part that scrolls, and it sits between the header and the bar, including their safe-area insets. The first and last parts of every page can be scrolled fully into view and tapped. The shell's height follows the visible window on mobile browsers (`100dvh`, with `100vh` as the fallback), so the bar is not pushed below the browser's toolbar.
- **No sideways scroll:** at 320px wide the header, the bar and the content area fit without a horizontal scrollbar.

### Behavior

- Links use `NavLink`, so moving between pages does not reload the browser, and the active link gets `aria-current="page"`.
- A link stays active on deeper paths of its page (e.g. `/transactions/123` highlights Transactions).
- The sidebar is a `<nav aria-label="Main">`. "Log out" is a `<button>`, because it performs an action and is not a page.
- Log out: the button is disabled while waiting.
  - `204`: the only success. The user goes to the Login page.
  - `401`: the server has no session for this browser any more, so the user is already logged out and also goes to the Login page.
  - Anything else: any other 2xx (e.g. `200`, `202`, which do not confirm that the session ended), any other error status (e.g. `404`, `500`) and a network failure. A short message "Could not log out. Try again." is shown in the sidebar, the user stays on the same page and the button is enabled again, so they never think they are logged out when they are not.
  - The user is never sent to Login without a `204` or `401`.
- A page that is not built yet shows `ComingSoon` with the page name, e.g. "Transactions: coming soon".
- **Mobile:** the bottom bar items are the same `NavLink`s, so they behave exactly as above: no reload, `aria-current="page"` on the active one only, and deeper paths keep their item active. The visible short label is also the link's accessible name (e.g. "Transfer"), so what a user sees is what a screen reader or voice control says; the full desktop label is not shown or read at this width.
- **Mobile logout** is the same button and the same `handleLogout`: disabled while waiting, `204` and `401` go to Login, and every other result shows "Could not log out. Try again." in the header and enables the button again.
- **Keyboard:** the tab order stays the DOM order (the six links, then "Log out") at every width, and every bar item and "Log out" show the same visible `:focus-visible` ring as on desktop.

## Acceptance criteria

- [ ] Every customer page (the six routes above) is shown inside the AppShell.
- [ ] No training notice or other banner is shown; the sidebar and the content area start at the top of the window, with no empty space above them.
- [ ] The sidebar shows the logo, the 5 links in the design's order, and "Log out" at the bottom.
- [ ] Clicking a link opens its page without a full page reload.
- [ ] The current page's link is highlighted and has `aria-current="page"`; no other link has it.
- [ ] Opening a path directly or refreshing (e.g. `/transactions`) highlights the right link.
- [ ] Clicking "Log out" sends `POST /api/auth/logout`; on `204` the browser goes to the Login page.
- [ ] On `401` (session already gone) the browser also goes to the Login page.
- [ ] On an unexpected 2xx (e.g. `200` or `202`) the error message is shown, the page does not change and "Log out" is enabled again.
- [ ] On any other logout failure (error status or network failure) the error message is shown, the page does not change and "Log out" is enabled again.
- [ ] Calls to `api()` without `expectedStatus` behave exactly as before.
- [ ] The AppShell routes sit inside slice A's protected-route mechanism.
- [ ] No duplicate router, constants or theme file is created when the skeleton already has one.
- [ ] The sidebar background is `#0B2E2A`, the primary color is `#0E7C66`, and the sidebar is 240px wide.
- [ ] Body text uses Inter; the logo and headings use Space Grotesk; both load with no internet connection.
- [ ] Colors and fonts come only from the variables in `theme.css` (no hex colors or font names in component CSS).
- [ ] Pages not built yet show the "Coming soon" placeholder.
- [ ] The three libraries are listed in the Libraries table of `AGENTS.md`.
- [ ] `npm run lint`, `typecheck` and `build` pass for the client; `npm run lint` and `npm run format:check` pass at the root.

Mobile layout:

- [ ] Above 768px (checked at 769, 1024 and 1440px) the page looks and behaves exactly as before: the sidebar with the logo, the six full labels and "Log out", and no header or bottom bar.
- [ ] At 768px or less (checked at 768, 390, 375 and 320px) the sidebar is not shown; the top header shows the logo and "Log out", and the bottom bar shows the six items in the sidebar's order, each with an icon and its short label (Overview, Transfer, Savings, Activity, Support, Profile).
- [ ] The current page's item is highlighted and has `aria-current="page"`; no other item has it. Opening a path directly, refreshing, and deeper paths (e.g. `/transactions/123`) highlight the right item.
- [ ] Tapping an item opens its page without a full page reload.
- [ ] At every width there is exactly one `<nav aria-label="Main">` and one "Log out" button that a screen reader can reach; icons are hidden from screen readers and every item's accessible name is its visible label.
- [ ] Mobile logout behaves exactly as on desktop for `204`, `401`, an unexpected 2xx, an error status and a network failure; the error message is fully visible in the header.
- [ ] Every bar item and "Log out" is at least 44 × 44px and shows a visible focus ring when reached with the keyboard.
- [ ] With simulated safe-area insets (top and bottom, e.g. an iPhone with a notch and home indicator), the logo, "Log out", icons and labels stay inside the safe area and the bar backgrounds reach the screen edges.
- [ ] On a page longer than the screen, the last element scrolls fully above the bottom bar and the first element sits fully below the header; nothing on any of the six pages is hidden behind either bar.
- [ ] No horizontal scrolling of the shell at 320, 375 and 768px wide.
- [ ] Resizing the window across 768px switches between the two layouts without a reload and keeps the page's state (for example values typed on the Transfer page).
- [ ] The mobile layout uses only existing theme variables for colors, fonts and radius; `theme.css` gains no variables, and no library is added.
- [ ] No backend, API or database file changes.

## Open questions

1. ~~**Skeleton hooks (slice A):** confirm, once the client skeleton is merged, the names of its router file, constants file, theme/global CSS file, protected-route guard, `api.ts` helper and the Login page path.~~ Resolved from the merged skeleton:
   - Router: `client/src/router.tsx` (`createBrowserRouter` from `react-router`). The AppShell layout route goes in the `children` of the `<RequireAuth />` route.
   - Constants: `client/src/constants.ts`, which already exports `ROUTES` (`home`, `login`) and `API` (`me`). The six pages are added to `ROUTES`, and `logout: '/auth/logout'` is added to `API`. After slice A's login merge, `ROUTES` also holds `adminLogin` and `admin`, and `API` holds `login`; both sets are kept.
   - Theme: `client/src/theme.css`, imported in `client/src/main.tsx`. It already defines `--color-primary`, `--color-page-bg`, `--radius` and placeholder `system-ui` fonts; the AppShell adds the missing variables and switches the fonts to the bundled ones.
   - Protected-route guard: `client/src/components/RequireAuth/RequireAuth.tsx`, which renders `<Outlet context={state.user} />` with the `User` type from `client/src/types.ts`.
   - API helper: `client/src/lib/api.ts` (`api<T>(path, options)`; `204` returns `undefined`, cookies are sent). It accepts every 2xx as success, so CMP-8 adds the opt-in `expectedStatus` option for logout (see UI, Files).
   - Login page path: `ROUTES.login` = `/login`.
   - `react-router` is already a client dependency and listed in `AGENTS.md`, so only the two font packages are added.
2. ~~**Admin and customer routes (slice A, Almog):** `RequireAuth` only checks that someone is logged in, so an admin session that opens `/overview` gets the customer AppShell. The server still checks each API call. Proposed fix: let the existing guard take the allowed role (`<RequireAuth role="customer" />` around the AppShell, `role="admin"` around admin pages) and send a signed-in user with the wrong role to their own home page. This changes slice A's shared guard, so it waits for Almog's agreement and is not part of CMP-8 yet.~~ Resolved: coordinated with Almog. The routing stays as it is in CMP-8 and CMP-10; any role-based route separation is slice A's change.
3. ~~**Support page (slice D, Noam):** PR #10 mounts `SupportPage` at `/support` directly under `RequireAuth`, outside the AppShell. Whichever of PR #10 and PR #22 merges second must put `SupportPage` in place of the Support `ComingSoon` inside the AppShell children, and keep a single `support` key in `ROUTES`.~~ Resolved: PR #10 merged with `SupportPage` inside the AppShell children and a single `support` key in `ROUTES`.
4. **Safe areas (slice A, Almog):** `env(safe-area-inset-*)` stays `0` on iPhones unless the viewport meta tag in `client/index.html` has `viewport-fit=cover`. That file is slice A's skeleton, so the one-attribute change needs Almog's agreement. With it, the public pages and the admin layout also reach under the notch area; they have no fixed bars, so their content is not covered, but Almog and Noam should check their pages at 375px.
5. **Breakpoints:** the shell switches at 768px, while some pages switch their own content at other widths (Dashboard and Transfer at 800px, Transfer and Home at 600px). Between 769 and 800px those pages already use their compact content next to the desktop sidebar, as today. A shared breakpoint for all pages is not part of this change.
