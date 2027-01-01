# Spec: 404 Not Found page

- **Owner:** Almog (slice A)
- **Status:** Agreed
- **Task:** CMP-27

## Goal

Someone who opens an address that does not exist sees a clear "We can't find that page." screen with links back into the app, instead of React Router's built-in error screen.

## Out of scope

- A real HTTP `404` status for page addresses. The client is a single-page app: its server sends `index.html` with `200` for every path, and React then shows this page.
- API 404s. Unknown `/api` paths already return JSON (`specs/project-skeleton.md`).
- Missing data inside an existing page, such as another user's ticket. Each page handles its own errors.
- A page for crashes (an error thrown while rendering).
- A different 404 page inside the customer sidebar or the admin area.

## API

None. The page makes no API calls.

## Database

No changes.

## UI

### Route

A catch-all route (`path: '*'`) at the end of `client/src/router.tsx`, outside `RequireAuth`. It also catches unknown addresses under real ones, such as `/admin/nothing`. The address bar keeps the address the person typed. No login is needed, and the page looks the same signed in or signed out.

### Page

`client/src/pages/NotFound/NotFoundPage.tsx`, following the "NotFound" artboard of the design canvas:

1. **Header**: the same as Home.
2. **Main**, on the dark green background:
   - Heading: "We can't find that page."
   - Text: "The link may be out of date, or the address may have a typo. Your accounts aren't affected."
   - "Back to home" goes to `/`.
   - "Go to my accounts" goes to `/overview`. Signed-out visitors are sent to Login by the existing guard.
   - The drawing: "404" with a vault door as the zero, an inline SVG named "404, with a vault door as the zero" for screen readers. On narrow screens it moves below the text.
3. **Footer**: the same as Home.

Where the artboard's header and footer differ from the Home page we built (for example its "Loans" link), the built Home page wins. The artboard's "Still stuck? Message support" line is left out on purpose.

### Shared header and footer

Home's header and footer move, with their styles, into `client/src/components/PublicLayout/`, and both pages use it. Home looks and behaves as before. The section links become `/#personal`, `/#features` and `/#help`, so they also work from the 404 page. Home scrolls to the section in the address once it has rendered, because the browser looks for it too early.

Colors come from `theme.css`. Shades the drawing needs that are not there yet are added there as variables.

## Acceptance criteria

- [ ] `/nothing`, `/nothing/here` and `/admin/nothing` show the 404 page, signed in and signed out, and the address does not change.
- [ ] "Back to home" opens `/`.
- [ ] "Go to my accounts" opens `/overview` when signed in as a customer, and Login when signed out.
- [ ] From the 404 page, "Help centre" in the header opens Home at the Help centre section.
- [ ] Every existing page still opens at its own address, and `/` looks and scrolls as before.
- [ ] At 375px wide the page has no horizontal scroll, and the drawing is below the text.
- [ ] The page makes no API calls.
- [ ] `npm run lint`, `npm run format:check`, and the client typecheck, tests and build pass.

## Open questions

None.
