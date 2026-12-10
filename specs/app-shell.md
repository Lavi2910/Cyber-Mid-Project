# Spec: AppShell (sidebar layout and theme)

- **Owner:** Adi (slice B)
- **Status:** Draft
- **Jira:** CMP-8

> **Review note (2026-12-10):** Adi (spec owner) authorized building CMP-8 before formal team approval, the same way CMP-14 and CMP-20 were built. The status stays **Draft** until the team approves this spec on PR #22. (The spec was first proposed alone on PR #3, which was closed when PR #22 brought the spec and its implementation together.)

## Goal

Every signed-in customer page shares one layout: the training notice on top, a dark sidebar with the Bastion Bank logo and the main links, and a content area where each slice shows its page. The same change adds the shared theme (colors and fonts) that every page uses.

## Out of scope

- The pages inside the shell. Each slice builds its own page and replaces its "Coming soon" placeholder.
- Login page and public Home (slice A). They do not use the AppShell.
- Admin pages. They get their own layout (slice D).
- Checking login itself. The server protects data with `requireAuth`, and slice A owns the protected-route mechanism; the shell does not call `/api/auth/me` on its own (see "Integration with slice A").
- Showing the user's name in the sidebar (the design does not have it).
- Mobile layout, collapsible sidebar, and a "page not found" screen.

## API

No new endpoints.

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

| Variable                      | Value                                  | Use                                  |
| ----------------------------- | -------------------------------------- | ------------------------------------ |
| `--color-primary`             | `#0E7C66`                              | Buttons, links, logo shield          |
| `--color-sidebar`             | `#0B2E2A`                              | Sidebar background                   |
| `--color-sidebar-active`      | `#14453E`                              | Background of the active link        |
| `--color-sidebar-text`        | `#CEE1DE`                              | Sidebar links and "Log out"          |
| `--color-sidebar-text-active` | `#FFFFFF`                              | Active link and logo text            |
| `--color-page-bg`             | `#F4F7F8`                              | Content area background              |
| `--color-notice-bg`           | `#FDF3C6`                              | Training notice background           |
| `--color-notice-text`         | `#5D390D`                              | Training notice text                 |
| `--font-body`                 | `'Inter Variable', sans-serif`         | Body text, sidebar links             |
| `--font-heading`              | `'Space Grotesk Variable', sans-serif` | Logo, page headings, amounts         |
| `--sidebar-width`             | `240px`                                | Sidebar width                        |
| `--notice-height`             | `32px`                                 | Training notice height               |
| `--radius`                    | `8px`                                  | Rounded corners (active link, cards) |

## Routes

Paths live in `client/src/constants.ts` (or the skeleton's existing constants file) as `ROUTES`, so the sidebar and every page link to the same place.

| Sidebar item       | Path            | Page owner |
| ------------------ | --------------- | ---------- |
| Overview           | `/overview`     | Adi (B)    |
| Transfer money     | `/transfer`     | Adi (B)    |
| Transactions       | `/transactions` | Leon (C)   |
| Support            | `/support`      | Noam (D)   |
| Profile & security | `/profile`      | Leon (C)   |

All five are child routes of the AppShell layout route. API paths stay under `/api`, so they never clash with these.

`/support` stays the customer Support route. Noam's real `SupportPage` (PR #10, not merged yet) replaces its `ComingSoon` placeholder inside the AppShell children when it merges; it must not be mounted outside the AppShell.

**Authenticated user context:** AppShell reads the authenticated
user from `RequireAuth` using `useOutletContext()` and forwards
the same user through `<Outlet context={user} />`.
This ensures that all child pages can access the authenticated
user using `useOutletContext()` without losing the context
provided by `RequireAuth`.

## UI

### Files

- `client/src/components/AppShell/AppShell.tsx`: the layout (notice, sidebar, content area).
- `client/src/components/AppShell/app-shell.css`: its styles, using only theme variables.
- `client/src/components/ComingSoon/ComingSoon.tsx`: placeholder for pages not built yet.
- `client/src/theme.css`: shared theme (see above).
- `client/src/constants.ts`: `ROUTES` for the five customer pages (see above).
- The skeleton's router file: the AppShell layout route and its five child routes are added there.
- `client/src/lib/api.ts` (shared helper): gets one optional option, `expectedStatus`. When it is set and the server answers a different 2xx status, `api()` throws `ApiError` with that status. Without the option nothing changes, so every other call keeps its current success behavior.

If the skeleton already has a constants, theme or router file, that file is extended instead (see "Integration with slice A").

### Layout (matches design pages 3–7)

- **Training notice**: full width at the very top, above the sidebar and the content. Text: "Bastion Bank is a fictional training app for a security course. Never enter real credentials." Centered, `--color-notice-bg` background, `--color-notice-text` text.
- **Sidebar**: left, `--sidebar-width` wide, full height under the notice, `--color-sidebar` background.
  - Logo at the top: a shield with a check mark (inline SVG, `--color-primary` fill, white check) and "Bastion Bank" in `--font-heading`, bold, about 20px, white.
  - Links in this order: Overview, Transfer money, Transactions, Support, Profile & security. Font `--font-body`, about 15px, `--color-sidebar-text`.
  - Each link is a block about 43px high with 14px side padding, 16px from the sidebar edges, 4px apart.
  - Active link: `--color-sidebar-active` background, `--radius` corners, white text.
  - "Log out" pinned to the bottom of the sidebar, same style as a link.
- **Content area**: right of the sidebar, `--color-page-bg` background, shows the page of the current path. The content scrolls; the sidebar stays in place.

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

## Acceptance criteria

Browser verification results and how to repeat them: `specs/app-shell-verification.md`.

- [ ] Every customer page (the five routes above) is shown inside the AppShell.
- [ ] The training notice is shown on top of every customer page with the exact text from the design.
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

## Open questions

1. ~~**Skeleton hooks (slice A):** confirm, once the client skeleton is merged, the names of its router file, constants file, theme/global CSS file, protected-route guard, `api.ts` helper and the Login page path.~~ Resolved from the merged skeleton:
   - Router: `client/src/router.tsx` (`createBrowserRouter` from `react-router`). The AppShell layout route goes in the `children` of the `<RequireAuth />` route.
   - Constants: `client/src/constants.ts`, which already exports `ROUTES` (`home`, `login`) and `API` (`me`). The five pages are added to `ROUTES`, and `logout: '/auth/logout'` is added to `API`. After slice A's login merge, `ROUTES` also holds `adminLogin` and `admin`, and `API` holds `login`; both sets are kept.
   - Theme: `client/src/theme.css`, imported in `client/src/main.tsx`. It already defines `--color-primary`, `--color-page-bg`, `--radius` and placeholder `system-ui` fonts; the AppShell adds the missing variables and switches the fonts to the bundled ones.
   - Protected-route guard: `client/src/components/RequireAuth/RequireAuth.tsx`, which renders `<Outlet context={state.user} />` with the `User` type from `client/src/types.ts`.
   - API helper: `client/src/lib/api.ts` (`api<T>(path, options)`; `204` returns `undefined`, cookies are sent). It accepts every 2xx as success, so CMP-8 adds the opt-in `expectedStatus` option for logout (see UI, Files).
   - Login page path: `ROUTES.login` = `/login`.
   - `react-router` is already a client dependency and listed in `AGENTS.md`, so only the two font packages are added.
2. **Admin and customer routes (slice A, Almog):** `RequireAuth` only checks that someone is logged in, so an admin session that opens `/overview` gets the customer AppShell. The server still checks each API call. Proposed fix: let the existing guard take the allowed role (`<RequireAuth role="customer" />` around the AppShell, `role="admin"` around admin pages) and send a signed-in user with the wrong role to their own home page. This changes slice A's shared guard, so it waits for Almog's agreement and is not part of CMP-8 yet.
3. **Support page (slice D, Noam):** PR #10 mounts `SupportPage` at `/support` directly under `RequireAuth`, outside the AppShell. Whichever of PR #10 and PR #22 merges second must put `SupportPage` in place of the Support `ComingSoon` inside the AppShell children, and keep a single `support` key in `ROUTES` (see `specs/app-shell-verification.md`, Support integration).
