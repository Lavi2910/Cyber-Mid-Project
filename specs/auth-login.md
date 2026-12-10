# Spec: Login, logout and current user

- **Owner:** Almog (slice A)
- **Status:** Draft

## Goal

A customer signs in on the Login page and an admin signs in on a separate Admin login page, with username and password. They stays signed in with a session cookie, and can sign out. Every other slice gets the signed-in user through `requireAuth`.

## Out of scope

- "Open an account" and "Forgot password" (static links for now).
- Two-step verification.
- Locking an account after failed attempts (decided: handled later, in the vulnerabilities phase).
- Planted vulnerabilities in login (added later on a `vuln/` branch).

## API

### `POST /api/auth/login`

Anyone can call it.

Request:

```json
{ "username": "dana.k", "password": "...", "remember": true, "portal": "customer" }
```

`portal` is `customer` (Login page) or `admin` (Admin login page). The server only accepts a customer on the customer portal and an admin on the admin portal. Anyone else gets the normal `401`, so the page does not reveal that the account exists.

Responses:

- `200` `{ "data": { "user": { "id": 100245, "username": "dana.k", "displayName": "Dana Katz", "role": "customer" } } }` and sets the `sid` cookie.
- `400` `{ "error": "Username and password are required" }`
- `401` `{ "error": "Wrong username or password" }` (same message whether the user does not exist, the password is wrong, or the role does not match the portal).

### `POST /api/auth/logout`

Signed-in users. Deletes the session row and clears the `sid` cookie. Returns `204`.

### `GET /api/auth/me`

Signed-in users. Returns `200` `{ "data": { "user": { "id", "username", "displayName", "role" } } }`, or `401` `{ "error": "Not logged in" }`.

### `requireAuth` and `requireAdmin` (shared contract)

- `requireAuth` reads the `sid` cookie, finds a session that has not expired, and sets `req.user = { id, username, role }`. Otherwise `401`.
- `requireAdmin` runs after `requireAuth` and returns `403` unless `req.user.role === 'admin'`.
- When `DEV_USER_ID` is set in `.env`, `requireAuth` loads that user instead of checking the cookie. This stays until real login is merged.

## Database

Migration `db/migrations/001_auth.sql` (full columns in `specs/db-schema.md`):

- `users`: `id`, `username` (unique), `password_hash`, `display_name`, contact fields, `role` (`customer` or `admin`), `status`, `created_at`.
- `sessions`: `id` (random token, the `sid` value), `user_id` → `users.id`, `expires_at`, `created_at`.

Seed: admin, dana.k, yoav.l, maya.c, omer.s, each with `SEED_USER_PASSWORD` from `.env`, stored hashed.

## Cookie

- Name `sid`, `HttpOnly`, `SameSite=Lax`, `Secure` in production.
- Without "Keep me logged in": session cookie, session expires after `SESSION_TTL_HOURS`.
- With it: cookie and session last `REMEMBER_ME_DAYS`.
- Both values come from env vars.

## UI

Two pages built from one shared `LoginForm` component (username, password, "Keep me logged in", "Sign in"):

- **Login** at `/login`, following the design. Sends `portal: "customer"`. On success goes to the Dashboard.
- **Admin login** at `/admin/login`, same form with an "Admin" title. Sends `portal: "admin"`. On success goes to the Admin page.

Both pages:

- While waiting: button disabled.
- On `401`: show "Wrong username or password" under the form.

## Acceptance criteria

- [ ] Correct username and password returns 200 and sets an `HttpOnly` `sid` cookie.
- [ ] Wrong password and unknown username both return 401 with the same message.
- [ ] `GET /api/auth/me` returns the user with the cookie and 401 without it.
- [ ] After logout, the old `sid` no longer works.
- [ ] An expired session returns 401.
- [ ] A customer gets 403 on an admin route; the admin gets through.
- [ ] An admin logging in on `/login`, or a customer on `/admin/login`, gets 401 with the normal message.
- [ ] Both login pages work and send the user to the right place.
- [ ] Passwords are stored hashed, never in plain text.
- [ ] With `DEV_USER_ID` set, `requireAuth` returns that user without a cookie.

## Open questions

None. Decided: admins use a separate login page; account lockout is left for the vulnerabilities phase.
