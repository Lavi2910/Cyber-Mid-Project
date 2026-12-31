# Spec: Public home page and Help centre search

- **Owner:** Almog (slice A)
- **Status:** Agreed

## Goal

A visitor who is not signed in opens `/` and sees the Bastion Bank home page from the design. In its Help centre section they can type words and see the help articles whose title or body contain them.

## Out of scope

- The sign up flow behind "Open an account" (see `specs/sign-up.md`).
- The "Personal" and "Business" nav links only scroll to sections of the same page. No separate pages.
- A page per help article. The article body is shown right under its title in the results.
- Adding, editing or deleting help articles (they come from the seed).
- Planted vulnerabilities in the search (added later on a `vuln/` branch).

## API

### `GET /api/help?q=<text>`

Anyone can call it (no `requireAuth`).

Query:

- `q`: optional text. Leading and trailing spaces are trimmed.
  - Missing or empty after trimming: returns all articles.
  - Otherwise returns the articles whose `title` or `body` contains `q`, ignoring upper and lower case.

The search is one parameterized query: `title ILIKE $1 OR body ILIKE $1`, with `$1 = '%' + q + '%'`. Results are ordered by `id`.

`%` and `_` in `q` are searched as plain characters, not as `ILIKE` wildcards: before wrapping `q`, the service escapes `\`, `%` and `_` with a `\` (the default `ILIKE` escape character).

Responses:

- `200` `{ "data": [{ "id": 1, "title": "How do I reset my password?", "body": "..." }] }`. An empty list when nothing matches.
- `400` `{ "error": "Search text must be a single value" }` when `q` is sent more than once (`?q=a&q=b`), because Express then gives an array, not a string.
- `400` `{ "error": "Search text is too long" }` when `q` is longer than `MAX_HELP_QUERY_LENGTH` (100) characters.

Module: `server/src/modules/help/` with `help-routes.ts`, `help-controller.ts` (reads `req.query.q` with a `typeof === 'string'` check), `help-service.ts` (the SQL). Mounted in `app.ts` at `/api/help`.

## Database

No changes. Reads `help_articles (id, title, body)` from `001_auth.sql`. The rows come from `db/seeds/001_auth.sql`.

## UI

`client/src/pages/Home/HomePage.tsx` replaces the placeholder. Public route `/`, no AppShell. Layout, text and colors follow the "Home" artboard of the design canvas, using the CSS variables in `theme.css`:

1. **Header**: logo + "Bastion Bank" (links to `/`), nav links Personal, Business, Help centre (scroll smoothly to page sections), "Log in" (goes to `/login`) and "Open an account" (goes to `/signup`). On phones (600px and narrower) the header is one row: the logo icon only (the name stays for screen readers), and the two buttons. The nav links are hidden.
2. **Hero**: "Banking that stays out of your way.", short text, "Log in to online banking" (to `/login`) and "How it works" (jumps to Help centre), and the drawn bank card.
3. **Features**: three cards, Everyday account, Transfers, Statements.
4. **Help centre**: a search form (input with a hidden label + Search button) and a results list.
   - On page load it shows all articles (calls `GET /api/help` with no `q`).
   - On submit it calls `GET /api/help?q=<text>` and shows "Showing results for: <text>" above the list.
   - Each result shows the title; clicking it opens the body under it (`<details>`/`<summary>`).
   - While loading: "Loading…". No matches: "No articles match "<text>"." On error: the error message in the error style.
5. **Already a customer?** with a "Log in" button to `/login`.
6. **Footer**: "© 2026 Bastion Bank, fictional, built for a security course." and Security, Privacy, Contact links (jump to Help centre).

The search form can be its own component in the same folder (`HelpSearch.tsx`) so `HomePage.tsx` stays short. The API path goes in `client/src/constants.ts` (`API.help`) and the article type in `client/src/types.ts`.

## Acceptance criteria

- [ ] `GET /api/help` (no `q`) returns all 6 seeded articles, ordered by `id`, without logging in.
- [ ] `GET /api/help?q=password` returns only articles with "password" in the title or body.
- [ ] `GET /api/help?q=PASSWORD` returns the same as `q=password`.
- [ ] `GET /api/help?q=%20%20` (only spaces) returns all articles.
- [ ] `GET /api/help?q=zzzz` returns `200` with `{ "data": [] }`.
- [ ] `GET /api/help?q=%25` (`%`) and `GET /api/help?q=_` return only articles that contain that character, not all articles.
- [ ] `GET /api/help?q=a&q=b` returns `400`.
- [ ] `GET /api/help?q=` followed by 101 characters returns `400`.
- [ ] `GET /api/help?q=' OR 1=1 --` returns `200` with `[]` (no SQL error: the query is parameterized).
- [ ] Opening `/` while signed out shows the home page, no redirect to login.
- [ ] The Help centre lists all articles on load, and a search narrows the list and shows "Showing results for".
- [ ] Clicking a result shows its body.
- [ ] A search with no matches shows the "No articles match" message; with the server stopped, the error message shows.
- [ ] "Log in" and "Log in to online banking" go to `/login`. "Open an account" goes to `/signup`.
- [ ] The page works at phone width (header and hero wrap, nothing overflows).

## Open questions

None.
