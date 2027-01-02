# AGENTS.md

Instructions for AI coding agents (Claude Code, Codex, Cursor and others) working in this repo. Humans should read CONTRIBUTING.md.

## Project

**Bastion Bank** is a fake online bank built by 4 students as a cyber course mid-project. First we build a working app; later we plant intentional vulnerabilities in it (OWASP style) for others to find. A vulnerability is only ever added on purpose, on a `vuln/` branch, marked with a `// VULN:` comment. Never "fix" a marked one, and never add one unless asked.

## Stack

- **client/**: React + Vite, TypeScript.
- **server/**: Node + Express, TypeScript. PostgreSQL with **raw SQL** (no ORM).
- **Docker Compose** runs client, server and postgres. `docker compose up` should start everything.
- Migrations and seed data are plain SQL run by a script in `server/`.

## Layout

- **client/**: React app
- **specs/**: feature specs (write these first)
- **vulnerabilities/**: one doc per planted vulnerability
- **server/**: Express API
- **db/**: SQL migrations and seeds
- **.github/**: CI, PR template, CODEOWNERS
- **eslint.config.js**: shared lint rules for client and server
- **.prettierrc.json**: shared formatting

## Shared contracts

Agreed by the whole team. Do not change them without telling everyone.

- Auth: session row in `sessions` table, cookie `sid`.
- `requireAuth` sets `req.user = { id, username, role }`. `requireAdmin` checks `role`.
- `audit(actorId, event)` logs to `audit_log`.
- All API routes live under `/api`.

## Who owns what

| Slice | Owner | Area                                                                                      | Tables                                                  |
| ----- | ----- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| A     | Almog | Skeleton (Docker, Express, Vite, migrations), Auth, Login page, public Home + help search | `users`, `sessions`, `password_resets`, `help_articles` |
| B     | Adi   | AppShell (sidebar), Dashboard, Transfers, payees                                          | `accounts`, `payees`, `transactions`                    |
| C     | Leon  | Transactions history, Statements, Profile and password                                    | `statements`                                            |
| D     | Noam  | Support tickets, Admin (users, stats, inbox), Audit log                                   | `tickets`, `ticket_messages`, `audit_log`               |

Stay inside the slice you were asked to work on. Read other slices' tables, but don't change their schema.

## How we work: spec first (SDD)

This is spec-driven development, not vibe coding. No feature is coded without a spec.

1. Write a short spec in `specs/<feature>.md` from `specs/_template.md`: goal, out of scope, API, DB, UI, acceptance criteria.
2. The team agrees on it and sets its status to **Agreed**.
3. Build exactly what the spec says. Each acceptance criterion should pass.
4. If the spec is wrong or missing something, stop and update the spec first, then the code.

For agents: if there is no agreed spec for the task, say so and help write one instead of coding. Don't add endpoints, columns, pages or libraries the spec doesn't list. Example: `specs/auth-login.md`.

## Code style

- Write clean, readable code: clear names, small functions, no dead code.
- Add short, clear comments that explain _why_, not what every line does.
- Keep it simple. This is a student project: no clever patterns, extra layers or abstractions, and no new library unless it is really needed.
- No hardcoded values. Secrets, passwords, URLs, ports and DB settings come from env vars (`.env`, never committed; list every variable in `.env.example`). Other fixed values go in one constants file, not scattered in the code. The only exception is a planted vulnerability (e.g. a hardcoded secret as a challenge), marked with `// VULN:`.
- Every library you add must be listed in the Libraries section below, in the same change.
- Use TypeScript everywhere (`.ts`, `.tsx` for React) and ES modules.
- Keep types simple: plain `type`/`interface` for data shapes (API bodies, DB rows). No `any` (use `unknown` and narrow it), no clever generics or type tricks.
- Types shared by several features go in one `types.ts` per app.
- No leftover `console.log`, commented-out code or `TODO`s without a name.

## Naming

- Variables and functions: `camelCase`. React components and their files: `PascalCase` (`LoginPage.tsx`). Other files: `kebab-case` (`auth-routes.ts`).
- Constants: `UPPER_SNAKE_CASE`. Env vars: `UPPER_SNAKE_CASE` (`DATABASE_URL`, `SESSION_SECRET`).
- DB tables and columns: `snake_case`, tables in plural (`users`, `ticket_messages`).
- API paths: lowercase plural nouns under `/api` (`/api/tickets/:id/messages`).

## Backend (server/)

- One folder per feature: `server/src/modules/<module>/` (e.g. `auth/`, `transfers/`). Each module has three files, and each file has one job:
  - `<module>-routes.ts`: maps each URL to a controller function and its middleware (`requireAuth`, `requireAdmin`). No logic.
  - `<module>-controller.ts`: reads and validates the request, calls the service, sends the response (and cookies). No SQL.
  - `<module>-service.ts`: business rules and the parameterized SQL. Never touches `req` or `res`.
- Shared helpers go in `server/src/lib/` (e.g. `auth.ts`, `db.ts`). Request checks that several modules need, like "is this a positive id", go in `lib/validate.ts` instead of being copied into each controller.
- Fixed values that are not settings (limits, cookie names, page sizes) go in `server/src/constants.ts`. Settings from env vars go in `server/src/config.ts`.
- Responses are JSON. Success looks like `{ "data": ... }`. Errors look like `{ "error": "Short message" }` with the right status code (400 bad input, 401 not logged in, 403 not allowed, 404 not found, 500 server error).
- Wrap async route code so errors reach one central error handler. Never send stack traces to the client.
- Validate input in the controller (required fields, types, ranges) unless the missing check is a planted vulnerability.

## Database (raw SQL)

- Always use parameterized queries: `db.query('SELECT * FROM users WHERE id = $1', [id])`. Never build SQL by joining strings with user input. A planted SQL injection is the only exception, marked with `// VULN:`.
- Schema changes only through a new numbered migration file (`db/migrations/005_add_payee_nickname.sql`). Never edit a migration that is already on `main`.
- Seed data goes in the seed script, not in migrations.
- Use a DB transaction when one action writes to several rows that must stay in sync (e.g. a transfer).
- Store passwords hashed, never in plain text (unless the plain text is a planted vulnerability).

## Frontend (client/)

- One folder per page: `client/src/pages/<Page>/` (e.g. `Login/`, `Dashboard/`). Shared components in `client/src/components/`.
- Function components and hooks only. Keep state local; lift it up only when two components need it.
- All API calls go through one small helper (`client/src/lib/api.ts`) that sends cookies and handles errors.
- Follow the design: colors, fonts and spacing come from shared CSS variables, not hardcoded in each component.
- Show loading and error states; never leave a blank screen.

## Planted vulnerabilities

- Only on a `vuln/` branch and only when asked.
- Mark each one right above the code: `// VULN: <OWASP category> – <what is wrong>`.
- Document each one in its own file, `vulnerabilities/<name>.md`, copied from `vulnerabilities/_template.md`, in the same PR as the code.
- Keep it small and on purpose. Everything around it stays clean and secure, so the bug is the only way in.

## Libraries

Every dependency in any `package.json` is listed here with why we use it. Add a row when you add one, remove it when you remove one.

| Library                            | Where                | Why                                                        |
| ---------------------------------- | -------------------- | ---------------------------------------------------------- |
| eslint                             | root (dev)           | Finds code mistakes (`npm run lint`)                       |
| @eslint/js                         | root (dev)           | ESLint's recommended JavaScript rules                      |
| globals                            | root (dev)           | Tells ESLint which globals exist in Node and the browser   |
| eslint-config-prettier             | root (dev)           | Turns off ESLint rules that clash with Prettier            |
| typescript                         | root (dev)           | TypeScript compiler, used for type checks (`tsc --noEmit`) |
| typescript-eslint                  | root (dev)           | Lets ESLint read TypeScript and adds its recommended rules |
| prettier                           | root (dev)           | Formats code the same way for everyone (`npm run format`)  |
| express                            | server               | HTTP server and routing                                    |
| pg                                 | server               | PostgreSQL client, for raw SQL queries                     |
| cookie-parser                      | server               | Reads the `sid` login cookie into `req.cookies`            |
| @types/cookie-parser               | server (dev)         | TypeScript types for cookie-parser                         |
| @types/express                     | server (dev)         | TypeScript types for Express                               |
| @types/pg                          | server (dev)         | TypeScript types for pg                                    |
| @types/node                        | server (dev)         | TypeScript types for Node                                  |
| typescript                         | client, server (dev) | Type checks in each app (`npm run typecheck`)              |
| react                              | client               | UI library                                                 |
| react-dom                          | client               | Renders React in the browser                               |
| react-router                       | client               | Pages, links and the login guard                           |
| @fontsource-variable/inter         | client               | Inter font bundled with the app, works offline             |
| @fontsource-variable/space-grotesk | client               | Space Grotesk font bundled with the app, works offline     |
| vite                               | client (dev)         | Dev server with hot reload, and the production build       |
| @vitejs/plugin-react               | client (dev)         | Lets Vite compile React (JSX)                              |
| @types/react                       | client (dev)         | TypeScript types for React                                 |
| @types/react-dom                   | client (dev)         | TypeScript types for react-dom                             |

## Git and PRs

- Branch names: `<type>/<short-name>` in lowercase. Types: `feat`, `fix`, `chore`, `test`, `refactor`, `vuln`. CI rejects anything else.
- Every change goes through a PR to `main`: CI green and 1 approval, then squash and merge. No direct pushes to `main`.
- Keep PRs small: one feature or fix per PR. Update the README or this file when you change how things work.
- **Never commit or push unless the person explicitly asks you to.** Leave changes uncommitted by default.

## Before you finish

From the repo root:

```bash
npm run lint
npm run format
```

Both must be clean; CI runs `npm run lint` and `npm run format:check`.
