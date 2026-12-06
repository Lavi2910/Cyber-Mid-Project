# Spec: Project skeleton (Docker, Express, Vite, migrations)

- **Owner:** Almog (slice A)
- **Status:** Draft
- **Jira:** Project skeleton: Docker Compose, Express, Vite

## Goal

Anyone on the team can clone the repo, copy `.env.example` to `.env`, run `docker compose up`, and get the client, the server and a seeded PostgreSQL database running. Every slice then adds its own pages, modules, migrations and seeds into a fixed layout.

## Out of scope

- Real login, logout and sessions (`specs/auth-login.md`). The skeleton only has the `DEV_USER_ID` stub of `requireAuth`.
- The `audit()` helper (slice D) and the AppShell, theme fonts and sidebar (slice B).
- The real Home and Login pages. The skeleton has placeholders at their paths.
- Production builds and deployment. Docker runs the dev servers with hot reload.
- Tests. Each feature adds its own.

## API

| Method | Path         | Auth   | Response                                                                          |
| ------ | ------------ | ------ | --------------------------------------------------------------------------------- |
| GET    | /api/health  | public | `200 { data: { status: "ok" } }` when the server can reach the database           |
| GET    | /api/auth/me | user   | `200 { data: { user } }` or `401 { error: "Not logged in" }` (from the auth spec) |

`/api/auth/me` is added now so the client's login guard works with `DEV_USER_ID`. Login and logout come with the auth feature.

Any other path under `/api` returns `404 { error: "Not found" }`. The shared error handler returns `413 { error: "Request body is too large" }` when Express rejects an oversized JSON body. Unexpected errors are logged on the server and return `500 { error: "Something went wrong" }` without a stack trace.

## Database

- `db/migrations/001_auth.sql`: `users`, `sessions` and `help_articles` as in `specs/db-schema.md`, plus the `pgcrypto` extension for password hashing.
- `db/seeds/001_auth.sql`: the 5 seed users from `specs/shared-contracts.md`. Their password is `SEED_USER_PASSWORD`, hashed with bcrypt by PostgreSQL (`crypt(password, gen_salt('bf'))`). Login later checks it the same way, so no hashing library is needed. Help articles are seeded with the Home page feature.

### Migration runner

`npm run migrate` in `server/` (Docker runs it before the server starts):

1. Creates a `schema_migrations` table (`filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ`) if missing.
2. Runs every file in `db/migrations/` in name order, then every file in `db/seeds/` in name order.
3. Skips files already listed in `schema_migrations`. Each file runs in its own transaction, together with its row in `schema_migrations`, so a failing file leaves nothing half done.
4. Seeds can read the seed password with `current_setting('app.seed_user_password')`. The runner sets it from `SEED_USER_PASSWORD` and stops with a clear message if it is missing.

To start over from an empty database: `docker compose down -v`, then `docker compose up`.

## Layout

```
client/                 React + Vite
  src/main.tsx          entry
  src/router.tsx        all routes (slice B adds the AppShell routes here)
  src/constants.ts      ROUTES (page paths) and API (API paths)
  src/theme.css         shared CSS variables
  src/types.ts          shared types (User)
  src/lib/api.ts        the one API helper
  src/components/RequireAuth/   login guard around signed-in pages
  src/pages/<Page>/     one folder per page
server/                 Express
  src/index.ts          starts the server
  src/app.ts            middleware, routes, 404 and error handler
  src/config.ts         reads env vars
  src/lib/db.ts         PostgreSQL pool
  src/lib/auth.ts       requireAuth, requireAdmin
  src/modules/<module>/ routes and queries per feature
  src/scripts/migrate.ts migration and seed runner
db/migrations/, db/seeds/
docker-compose.yml, .env.example
```

The server runs TypeScript directly with Node's built-in type stripping, so there is no build step and no extra runner library.

### Client pieces other slices use

- `api<T>(path, options?)` in `client/src/lib/api.ts`: calls `${VITE_API_URL}/api${path}` with cookies, sends and reads JSON, returns `data`, and throws an `ApiError` (an `Error` with the server's `error` message and the HTTP `status`). `204` returns `undefined`.
- `RequireAuth` in `client/src/components/RequireAuth/`: a layout route. It calls `GET /api/auth/me`; while waiting it shows "Loading…", on `401` it sends the user to `ROUTES.login`, on any other error it shows the message. Signed-in pages are its child routes. Child pages can read the user with `useOutletContext<User>()`.
- `ROUTES` in `client/src/constants.ts`: `home` (`/`) and `login` (`/login`). Each slice adds its own paths.
- `API` in `client/src/constants.ts`: the API paths the client calls, passed to `api()` (`API.me` is `/auth/me`). No API path is typed anywhere else. Each slice adds its own endpoints.
- `theme.css`: `--color-primary` and `--color-page-bg` (values from `specs/app-shell.md`), `--font-body`, `--font-heading` (system fonts until slice B bundles Inter and Space Grotesk) and `--radius`. Slice B adds the sidebar colors and the fonts.

## Environment variables

On top of `specs/shared-contracts.md`:

| Name              | Example | Used by                               |
| ----------------- | ------- | ------------------------------------- |
| POSTGRES_USER     | bastion | Docker `db` service, server in Docker |
| POSTGRES_PASSWORD | bastion | Docker `db` service, server in Docker |
| POSTGRES_DB       | bastion | Docker `db` service, server in Docker |
| POSTGRES_PORT     | 5432    | Docker: database port on your machine |
| CLIENT_PORT       | 5173    | Docker and Vite: client port          |

In Docker the server builds its `DATABASE_URL` from the `POSTGRES_*` values (host `db`). `DATABASE_URL` in `.env` points to `localhost`, for running the server outside Docker.

CORS: the server allows requests with cookies only from `CLIENT_ORIGIN`.

Docker publishes the `db`, `server` and `client` ports on `127.0.0.1` only, so other machines on the same network can't reach the dev stack (which logs anyone in as `DEV_USER_ID`).

## CI

- The `client` and `server` jobs also run `npm ci` at the root, because the shared ESLint config lives there.
- The `server` job sets `SEED_USER_PASSWORD`, so `npm run migrate` can run the seeds.
- The `docker-compose` job copies `.env.example` to `.env`, starts everything on an empty database with `docker compose up --wait`, and checks that `/api/health` and the client answer (a smoke test). On failure it prints the container logs.
- The `server` service has a Docker healthcheck on `/api/health`, so `--wait` knows when migrations are done and the API is up.

## Libraries

| Library                                | Where        | Why                             |
| -------------------------------------- | ------------ | ------------------------------- |
| express                                | server       | HTTP server and routing         |
| pg                                     | server       | PostgreSQL client for raw SQL   |
| @types/express, @types/pg, @types/node | server (dev) | Types for the above and Node    |
| react, react-dom                       | client       | UI                              |
| react-router                           | client       | Pages and the login guard       |
| vite, @vitejs/plugin-react             | client (dev) | Dev server and build            |
| @types/react, @types/react-dom         | client (dev) | Types for React                 |
| typescript                             | both (dev)   | `npm run typecheck` in each app |

## Acceptance criteria

- [ ] After `cp .env.example .env`, `docker compose up` starts `db`, `server` and `client` with no errors.
- [ ] The client opens at `http://localhost:5173` and the server answers `GET http://localhost:3000/api/health` with `{ "data": { "status": "ok" } }`.
- [ ] On an empty database, the runner applies all migrations, then all seeds, in number order.
- [ ] Running `npm run migrate` again applies nothing and gives no error.
- [ ] A failing migration stops the runner and leaves that file not applied.
- [ ] The 5 seed users exist and their passwords are stored hashed.
- [ ] With `DEV_USER_ID=100245`, `GET /api/auth/me` returns Dana; with it empty, it returns `401`.
- [ ] An unknown `/api` path returns `404 { error }`; a thrown error returns `500 { error }` with no stack trace.
- [ ] Opening a page inside `RequireAuth` without a user sends the browser to `/login`.
- [ ] Editing a file in `client/src` or `server/src` reloads the app without restarting Docker.
- [ ] `npm run lint`, `typecheck` and `build` pass in `client/`; `npm run lint`, `typecheck` and `migrate` pass in `server/`; `npm run lint` and `npm run format:check` pass at the root.

## Open questions

None.
