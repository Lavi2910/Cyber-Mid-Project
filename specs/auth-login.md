# Spec: Login, logout and current user

- **Owner:** Almog (slice A)
- **Status:** Draft

## Goal

A customer or admin signs in with username and password, stays signed in with a session cookie, and can sign out. Every other slice gets the signed-in user through `requireAuth`.

## Out of scope

- "Open an account" and "Forgot password" (static links for now).
- Two-step verification.
- Planted vulnerabilities in login (added later on a `vuln/` branch).

## API

### `POST /api/auth/login`

Anyone can call it.

Request:

```json
{ "username": "dana.k", "password": "...", "remember": true }
```

Responses:

- `200` `{ "user": { "id": 100245, "username": "dana.k", "role": "customer" } }` and sets the `sid` cookie.
- `400` `{ "error": "Username and password are required" }`
- `401` `{ "error": "Wrong username or password" }` (same message whether the user exists or not).

### `POST /api/auth/logout`

Signed-in users. Deletes the session row and clears the `sid` cookie. Returns `204`.

### `GET /api/auth/me`

Signed-in users. Returns `200` `{ "user": { "id", "username", "role" } }`, or `401` `{ "error": "Not logged in" }`.

### `requireAuth` and `requireAdmin` (shared contract)

- `requireAuth` reads the `sid` cookie, finds a session that has not expired, and sets `req.user = { id, username, role }`. Otherwise `401`.
- `requireAdmin` runs after `requireAuth` and returns `403` unless `req.user.role === 'admin'`.
- When `DEV_USER_ID` is set in `.env`, `requireAuth` loads that user instead of checking the cookie. This stays until real login is merged.

## Database

Migration `server/migrations/001_users_sessions.sql`:

- `users`: `id`, `username` (unique), `password_hash`, `display_name`, `role` (`customer` or `admin`), `created_at`.
- `sessions`: `id` (random token, the `sid` value), `user_id` → `users.id`, `expires_at`, `created_at`.

Seed: admin, dana.k, yoav.l, maya.c, omer.s, with hashed passwords taken from `.env.example`.

## Cookie

- Name `sid`, `HttpOnly`, `SameSite=Lax`, `Secure` in production.
- Without "Keep me logged in": session cookie, session expires after `SESSION_TTL_HOURS`.
- With it: cookie and session last `REMEMBER_ME_DAYS`.
- Both values come from env vars.

## UI

Login page, following the design: username, password, "Keep me logged in", and a "Sign in" button.

- While waiting: button disabled.
- On `401`: show "Wrong username or password" under the form.
- On success: go to the Dashboard (admins go to the Admin page).

## Acceptance criteria

- [ ] Correct username and password returns 200 and sets an `HttpOnly` `sid` cookie.
- [ ] Wrong password and unknown username both return 401 with the same message.
- [ ] `GET /api/auth/me` returns the user with the cookie and 401 without it.
- [ ] After logout, the old `sid` no longer works.
- [ ] An expired session returns 401.
- [ ] A customer gets 403 on an admin route; the admin gets through.
- [ ] Passwords are stored hashed, never in plain text.
- [ ] With `DEV_USER_ID` set, `requireAuth` returns that user without a cookie.

## Open questions

- Should admins use the same login page, or a separate one?
- Lock the account after several failed attempts, or leave that open as a planted weakness later?
