# Spec: Login, logout and current user

- **Owner:** Almog (slice A)
- **Status:** Agreed

## Goal

A customer signs in on the Login page and an admin signs in on a separate Admin login page, with username and password. They stay signed in with a session cookie, and can sign out. Every other slice gets the signed-in user through `requireAuth`.

## Out of scope

- "Open an account" and "Forgot password" (static links for now).
- Two-step verification.
- Locking an account after failed attempts (decided: handled later, in the vulnerabilities phase).
- Planted vulnerabilities in login (added later on a `vuln/` branch).
- The Login and Admin login pages themselves. They are a separate, later task; their behavior is described under UI so the API fits them.

## API

### `POST /api/auth/login`

Anyone can call it.

Request:

```json
{ "username": "dana.k", "password": "...", "remember": true, "portal": "customer" }
```

- `username` and `password`: required, non-empty strings.
- `remember`: optional boolean, default `false` ("Keep me logged in").
- `portal`: `customer` (Login page) or `admin` (Admin login page). The server only accepts a customer on the customer portal and an admin on the admin portal.

The server signs the user in only if all of these hold: the username exists, the password matches, the role matches the portal, and the user's `status` is `active`. Anything else gets the same `401`, so the page never reveals whether an account exists or is locked.

The password is checked in SQL with pgcrypto, the same way the seed hashes it: `password_hash = crypt($2, password_hash)`.

On success the server creates a row in `sessions` (a new random `id`, the `user_id`, and `expires_at`, see Cookie) and sets the `sid` cookie to that `id`. If the browser already sent a `sid` (someone logs in again in the same browser), that old session row is deleted first, so a later logout leaves no session behind.

Responses:

- `200` `{ "data": { "user": { "id": 100245, "username": "dana.k", "displayName": "Dana Katz", "role": "customer" } } }` and sets the `sid` cookie.
- `400` `{ "error": "Username and password are required" }` when either is missing or empty.
- `400` `{ "error": "Invalid portal" }` when `portal` is not `customer` or `admin`.
- `400` `{ "error": "Remember must be true or false" }` when `remember` is sent but is not a boolean (for example the text `"true"`).
- `401` `{ "error": "Wrong username or password" }` for every other failure (unknown user, wrong password, role does not match the portal, account not `active`).

### `POST /api/auth/logout`

Signed-in users (`requireAuth`). Deletes this session's row from `sessions` and clears the `sid` cookie. Returns `204` with no body.

### Audit events

Through the shared `audit(actorId, event)` helper (`specs/shared-contracts.md`):

- `login.succeeded`, actor = the user who logged in.
- `login.failed`, actor = `null` (the username may not exist, and looking it up would add a query just for the log).
- `logout`, actor = the user who logged out.

### `GET /api/auth/me`

Signed-in users (`requireAuth`). Returns `200` `{ "data": { "user": { "id", "username", "displayName", "role" } } }`, or `401` `{ "error": "Not logged in" }`.

The page calls it on load to know whether someone is signed in.

### `requireAuth` and `requireAdmin` (shared contract)

The signatures and `req.user` shape do not change, so no other slice has to change its code.

- `requireAuth`:
  1. Reads the `sid` cookie.
  2. Looks up the session with that `id` whose `expires_at` is still in the future and whose user is still `active`. Locking an account stops its existing sessions right away.
  3. If found, sets `req.user = { id, username, displayName, role }` and continues.
  4. If not found and `DEV_USER_ID` is set, loads that user instead (dev fallback, see below).
  5. Otherwise `401` `{ "error": "Not logged in" }`.
- `requireAdmin` runs after `requireAuth` and returns `403` `{ "error": "Admins only" }` unless `req.user.role === 'admin'`.

**Dev fallback.** A real session always wins over `DEV_USER_ID`. The fallback stays only so teammates can keep working until the Login page is merged; then `DEV_USER_ID` is removed from `.env.example` and from `requireAuth`. Leave it empty to test real login.

Expired rows are simply ignored by the lookup. Cleaning them out of the table is out of scope.

## Database

No new migration. Uses the tables from `db/migrations/001_auth.sql` (full columns in `specs/db-schema.md`):

- `users`: `id`, `username` (unique), `password_hash`, `display_name`, `role` (`customer` or `admin`), `status` (`active` or `locked`).
- `sessions`: `id` (random token, the `sid` value), `user_id` → `users.id`, `expires_at`, `created_at`.

The session `id` is 32 random bytes from Node's `crypto.randomBytes`, written as hex, so it cannot be guessed.

Seed: admin, dana.k, yoav.l, maya.c, omer.s, each with `SEED_USER_PASSWORD` from `.env`, stored hashed. omer.s is `locked`, so he cannot sign in.

## Cookie

- Name `sid` (in `server/src/constants.ts`), `HttpOnly`, `SameSite=Lax`, `Path=/`.
- `Secure` when `COOKIE_SECURE=true` (new env var, `false` in `.env.example` for local http; `true` in production, which runs on https). The server refuses to start unless it is exactly `true` or `false`, so a typo cannot quietly turn `Secure` off.
- Without "Keep me logged in": a browser-session cookie (no `Max-Age`, gone when the browser closes). The session row expires after `SESSION_TTL_HOURS`.
- With it: cookie `Max-Age` and session row both last `REMEMBER_ME_DAYS`.
- Both values come from env vars (`SESSION_TTL_HOURS` and `REMEMBER_ME_DAYS`, already in `.env.example`). The server checks at startup that both are positive numbers and refuses to start otherwise.
- Logout clears the cookie with the same name and path.

## Server files

Each backend module has three files (team rule):

- `server/src/modules/auth/auth-routes.ts`: paths and middleware only.
- `server/src/modules/auth/auth-controller.ts`: reads the request, validates it, calls the service, sends the response and the cookie.
- `server/src/modules/auth/auth-service.ts`: all the SQL (check the password, create, find and delete a session).
- `server/src/lib/auth.ts`: `requireAuth` and `requireAdmin`, using the service to look up the session.
- `server/src/config.ts`: reads `SESSION_TTL_HOURS`, `REMEMBER_ME_DAYS` and `COOKIE_SECURE`.
- The `health` module is split the same way (`health-routes.ts`, `health-controller.ts`, `health-service.ts`), with no change to what `GET /api/health` returns.

## Tests

`server/src/modules/auth/auth.test.ts`, an integration test in the same style as the tickets test: log in, check that `/me` returns the user, log out, check that the old cookie gets 401 and the session row is gone. Plus: a locked user's existing session gets 401.

## Libraries

- `cookie-parser` (server): reads the `sid` cookie from the request into `req.cookies`. Express can set and clear cookies by itself, but not read them. Added to the Libraries table in `AGENTS.md`.

## UI

Built in the later Login page task. Two pages from one shared `LoginForm` component (username, password, "Keep me logged in", "Sign in"):

- **Login** at `/login`, following the design. Sends `portal: "customer"`. On success goes to `/overview` (the Overview page in the AppShell, see `specs/app-shell.md`).
- **Admin login** at `/admin/login`, same form with an "Admin" title. Sends `portal: "admin"`. On success goes to `/admin`.

Both pages:

- While waiting: button disabled.
- On `401`: show "Wrong username or password" under the form.

## Acceptance criteria

API (this task):

- [ ] Correct username and password returns 200 and sets an `HttpOnly` `sid` cookie, and a matching row exists in `sessions`.
- [ ] Wrong password and unknown username both return 401 with the same message.
- [ ] A missing username or password returns 400.
- [ ] `remember` sent as anything but `true` or `false` returns 400.
- [ ] A locked user (omer.s) gets 401 with the normal message.
- [ ] An admin logging in with `portal: "customer"`, or a customer with `portal: "admin"`, gets 401 with the normal message.
- [ ] Without "Keep me logged in", `expires_at` is `SESSION_TTL_HOURS` from now and the cookie has no `Max-Age`; with it, both are `REMEMBER_ME_DAYS`.
- [ ] `GET /api/auth/me` returns the user with the cookie and 401 without it (with `DEV_USER_ID` empty).
- [ ] After logout, the session row is gone and the old `sid` gets 401.
- [ ] An expired session returns 401.
- [ ] Locking a user makes their existing session return 401.
- [ ] Logging in twice in the same browser and then logging out leaves no session row for that browser.
- [ ] Login success, login failure and logout each call `audit()` with the event above.
- [ ] The server does not start when `SESSION_TTL_HOURS` or `REMEMBER_ME_DAYS` is not a positive number, or `COOKIE_SECURE` is not `true` or `false`.
- [ ] A customer gets 403 on an admin route; the admin gets through.
- [ ] Passwords are stored hashed, never in plain text.
- [ ] With `DEV_USER_ID` set and no cookie, `requireAuth` returns that user; with a valid cookie, the cookie's user wins.

Pages (later Login page task):

- [ ] Both login pages work: a customer lands on `/overview`, an admin on `/admin`.

## Open questions

None. Decided: admins use a separate login page; account lockout is left for the vulnerabilities phase; the `DEV_USER_ID` fallback is removed when the Login page is merged.
