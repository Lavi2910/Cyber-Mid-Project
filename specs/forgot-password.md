# Spec: Forgot password

- **Owner:** Almog (slice A)
- **Status:** Agreed

## Goal

A customer who forgot their password can get a reset link and choose a new password.

## Out of scope

- Sending real emails. The server prints the reset link in its log, and we pretend that is the email.
- Password reset for admins.
- Limiting how many times someone can ask for a link.
- Planted vulnerabilities (added later on a `vuln/` branch).

## How it works

1. The customer clicks "Forgot password?" on the Login page and types their username.
2. The server creates a reset link and prints it in the server log.
3. The customer opens the link and types a new password.
4. The customer logs in with the new password.

## API

Anyone can call both endpoints.

### `POST /api/auth/forgot-password`

Request: `{ "username": "dana.k" }`

If the user is an active customer, the server deletes their old reset tokens, saves a new one and logs the link: `<CLIENT_ORIGIN>/reset-password?token=<token>`.

- `200` `{ "data": { "message": "If the account exists, we sent a reset link" } }`. The answer is the same for unknown, locked and admin users, so nobody can check which usernames exist.
- `400` `{ "error": "Username is required" }` when it is missing or empty.

### `POST /api/auth/reset-password`

Request: `{ "token": "...", "newPassword": "..." }`

The new password follows the same rules as in `specs/password-change.md` (4 characters or more, up to 72 bytes).

In one DB transaction, the server deletes the token, saves the new password hash and deletes all the user's sessions. This logs them out everywhere.

- `204` with no body on success.
- `400` `{ "error": "Invalid new password" }` when the password is missing or breaks the rules. The token still works after this.
- `400` `{ "error": "Reset link is invalid or expired" }` when the token is missing, wrong, used or expired, or the user is no longer an active customer.

### Audit events

- `password.reset_requested`: a link was created. Actor = the user.
- `password.reset`: the password was changed. Actor = the user.

## Database

New migration `db/migrations/012_password_resets.sql`, table `password_resets`:

| Column     | Type                                  | Notes                                |
| ---------- | ------------------------------------- | ------------------------------------ |
| token_hash | TEXT PRIMARY KEY                      | SHA-256 of the token, not the token  |
| user_id    | INTEGER NOT NULL → users.id           | deleted when the user is deleted     |
| expires_at | TIMESTAMPTZ NOT NULL                  | 30 minutes after the link is created |
| created_at | TIMESTAMPTZ NOT NULL, default `now()` |                                      |

The token is 32 random bytes, written as hex. The 30 minutes is a constant in `server/src/constants.ts`.

## UI

Both pages look like the Login page. The button is disabled while waiting, and errors show under the form.

- **Forgot password** (`/forgot-password`): a username field and a "Send reset link" button. On success, show the server's message.
- **Reset password** (`/reset-password`): "New password" and "Confirm new password" fields. If they do not match, show "Passwords do not match" and do not call the API. On success, show "Password changed" and a link to Login.
- **Login**: "Forgot password?" now opens `/forgot-password`. The Admin login page no longer shows this link.

## Acceptance criteria

- [ ] Asking for a link for dana.k prints a reset link in the server log.
- [ ] Unknown, locked and admin usernames get the same answer as dana.k, but no link is created.
- [ ] After a reset, the new password works and the old one does not.
- [ ] A link works only once, and not after 30 minutes.
- [ ] Asking for a new link makes the old link stop working.
- [ ] After a reset, all the user's old sessions get 401.
- [ ] A new password that is too short returns 400 and the link still works.
- [ ] The database has only the hash of the token.
- [ ] Both audit events are saved.
- [ ] The Admin login page has no "Forgot password?" link.

## Open questions

None.
