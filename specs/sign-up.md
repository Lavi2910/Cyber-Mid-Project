# Spec: Sign up

- **Owner:** Almog (slice A)
- **Status:** Agreed

## Goal

A visitor opens a bank account on a public Sign up page. After signing up they are logged in and land on the Overview page with one empty current account.

## Out of scope

- Checking that the email or phone is real (no codes, no emails sent).
- Creating admins. Sign up only makes customers.
- "Forgot password", CAPTCHA and rate limiting.
- Planted vulnerabilities (added later on a `vuln/` branch).

## API

### `POST /api/auth/signup`

Anyone can call it.

```json
{
  "username": "noa.b",
  "password": "...",
  "displayName": "Noa Bar",
  "email": "noa@example.com",
  "phone": "+972 50-555-0100"
}
```

All fields are required strings. Spaces at the ends are removed, except in the password.

| Field         | Rule                                                                 |
| ------------- | -------------------------------------------------------------------- |
| `username`    | 3 to 30 characters: lowercase English letters, digits, `.`, `_`, `-` |
| `password`    | Same rules as change password: 4 characters to 72 bytes              |
| `displayName` | Same rules as the Profile page (up to 100 characters)                |
| `email`       | Same rules as the Profile page                                       |
| `phone`       | Same rules as the Profile page                                       |

The server ignores any other field. `role` and `status` never come from the request.

On success the server:

1. Creates the user and their account in one DB transaction.
2. Logs them in the same way as login without "Keep me logged in": it deletes the browser's old session if there is one, creates a new one and sets the `sid` cookie.
3. Calls `audit(userId, 'user.created')`.

Responses:

- `201` `{ "data": { "user": { "id", "username", "displayName", "role" } } }` and the `sid` cookie.
- `400` `{ "error": "Invalid <field>" }` for the first missing or bad field, e.g. `Invalid email`.
- `409` `{ "error": "Username is already taken" }`.

## Database

No new migration. One new row in each table:

- `users`: the password is hashed with `crypt()`, like in change password. Role `customer`, status `active`.
- `accounts`: type `current`, balance `0`, daily limit `500000` cents (same as the seed). The account number is `099-` plus the user id, like the seed users (user 100689 gets `099-100689`).

Two people may use the same email or phone. Only the username is unique.

## UI

**Sign up page** at `/signup`, with the same look as the Login page.

- Fields: full name, username, email, phone, password, confirm password. Button: "Open account".
- The page checks the rules and that both passwords match before sending. Each error shows under its field.
- While waiting, the button is disabled.
- On success: go to `/overview`.
- On a server error: show the message under the form and keep what the user typed.
- Link at the bottom: "Already have an account? Log in".

"Open an account" on the Home and Login pages now goes to `/signup`.

## Other changes

- The Profile and password checks move to `server/src/lib/validate.ts`, so sign up can use them too. Profile works the same as before. In the client, sign up reuses the checks from the Profile page files.
- Add the endpoint to `specs/api.md` and the `user.created` event to `specs/shared-contracts.md`.
- Update the "Open an account" lines in `specs/auth-login.md` and `specs/home-help-search.md`.
- Tell the team: Adi (sign up adds rows to `accounts`), Leon (Profile checks move) and Noam (new audit event).

## Acceptance criteria

- [ ] Valid details return 201, set an `HttpOnly` `sid` cookie, and `GET /api/auth/me` returns the new user.
- [ ] The new user can log out and log in again with the same password.
- [ ] The new user has one current account with balance 0, and it shows on the Overview page.
- [ ] A taken username returns 409 and creates nothing.
- [ ] A missing or bad field returns 400 and creates nothing.
- [ ] Sending `"role": "admin"` still creates a customer.
- [ ] If creating the account fails, no user is left behind.
- [ ] The password is stored hashed.
- [ ] Sign up writes `user.created` to the audit log.
- [ ] Passwords that do not match show an error, and nothing is sent.
- [ ] "Open an account" on Home and Login opens `/signup`.
- [ ] The existing Profile and password tests still pass.

## Open questions

None. Decided: new accounts start with 0.
