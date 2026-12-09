# Spec: CMP-17 — Password change

- **Owner:** Leon (slice C)
- **Status:** Draft

## Goal

Signed-in users can change their own password from the existing Profile & security page by supplying their current password and confirming the new one.

### Existing project requirements

- CMP-17 calls for the Profile form and `POST /api/profile/password`. The [API contract](./api.md) already names the two request fields and the `204`, `400` and wrong-password `401` outcomes. The [shared contracts](./shared-contracts.md) define authentication, the error envelope and `password.changed`.
- The original [Profile design](../../Bastion-Slice-C-Lab/docs/Profile.dc.html) shows New password, Confirm new password, “At least 4 characters.” and Update password in the Change password card. Four characters is the intentional course-project minimum, not production guidance. Current password is the only field added to the design, because the API requires it.
- Preserve [CMP-16](./profile.md) and the existing Node 24.23.0 / `bastion-cmp13` Compose environment (frontend `localhost:5174`, API `localhost:3001`, PostgreSQL host port `55433`). Do not change original application data during verification.

## Out of scope

- Password resets, composition rules or strength scoring, password history, mandatory rotation and disallowing reuse. No new hashing or testing libraries.
- Session invalidation or rotation, cookie changes, forced logout on success, rate limiting, account lockout, a new CSRF policy, or changes to login or `DEV_USER_ID` behavior.
- AppShell, RequireAuth, unrelated pages, and changes to Personal details. Two-step verification and Active sessions stay static and unavailable.
- Schema, migration, seed and environment changes. This Draft describes implementation only; no application code is part of Phase A.

## API

### `POST /api/profile/password`

Use the existing Profile router, controller and service. Run `requireAuth`; the controller takes the only actor ID from `authenticatedUser(req).id`. Customers and admins can change only their own password. Do not accept a target ID in the body or path, or use query parameters to select a user. The endpoint accepts `Content-Type: application/json` (including normal media type parameters) and an object with exactly these two fields:

```json
{ "currentPassword": "<current password>", "newPassword": "<new password>" }
```

| Status | Response                                       | Condition                                                         |
| ------ | ---------------------------------------------- | ----------------------------------------------------------------- |
| `204`  | No body                                        | The password write committed.                                     |
| `400`  | `{ "error": "Invalid password change" }`       | Missing or invalid fields or unsupported request body/media type. |
| `400`  | `{ "error": "Invalid JSON" }`                  | Malformed JSON, following the shared parser error convention.     |
| `401`  | `{ "error": "Not logged in" }`                 | Shared `requireAuth` rejection.                                   |
| `401`  | `{ "error": "Current password is incorrect" }` | Authenticated request; the conditional update matched no row.     |
| `500`  | `{ "error": "Something went wrong" }`          | Unexpected failure.                                               |

The two `401` messages are stable contract values; no new envelope or error-code field. An actor row that disappears after auth also produces a non-match; do not reveal whether the row still exists. For parseable requests that reach the router, auth runs before field validation. Send `Cache-Control: private, no-store` on every response, including parser, auth and database errors; the existing early `/api/profile` header already covers this subpath. Return no password, hash, cookie or session token.

### Technical decisions: validation and errors

- Reject missing bodies, null, scalars, arrays and objects lacking either own field or containing any additional field (including confirmation, IDs or role). Do not coerce. Like CMP-16, use a narrowly scoped JSON parser that allows syntactically valid scalars through to controller validation without changing parser behavior for any other route. Require JSON rather than accepting a form or text body; keep the existing parser size limit.
- Both values must be strings and must not be empty, whitespace-only, contain NUL or contain an unpaired Unicode surrogate. Use trimming only to detect all-whitespace input; measure and pass the original strings unchanged. Do not trim, normalize, lowercase or otherwise transform accepted values. Do not reuse the Personal details character filter, which rejects additional controls. Valid surrogate pairs are accepted.
- The new password must have at least **four Unicode code points** (not UTF-16 code units or grapheme clusters) and at most **72 UTF-8 bytes**, inclusive. Measure code points by Unicode iteration and bytes with the platform UTF-8 encoder after checking for lone surrogates. Reject over-limit new passwords rather than relying on bcrypt truncation. No composition rules; exact reuse is allowed and still writes a fresh hash.
- The current password has no four-character minimum and no separate 72-byte input cap. The base [auth module](../server/src/modules/auth/auth-routes.ts) only serves `/me`; [Slice A’s login revision](https://github.com/Lavi2910/Cyber-Mid-Project/tree/b7b5ade/server/src/modules/auth) uses `requiredText` to reject missing, blank and NUL input, preserves the original string, has no bcrypt byte-length check and verifies with `crypt(password, password_hash)`. Pass the entire current password to pgcrypto so existing credentials that login accepts under bcrypt’s 72-byte semantics can be changed. Do not pre-truncate either field or add new character/composition rules beyond the requested checks. The existing request size limit still applies.
- The central handler logs raw unexpected errors. Scope error handling separately to the early POST parser and the authenticated Profile route, which runs after shared middleware. Map recognized parser input errors to fixed `400` responses (preserve `Invalid JSON` for syntax failures); sanitize unexpected parser, auth and query failures before forwarding them to the central handler as a fresh, fixed-message error with no cause or attached data. Leave shared logging unchanged. Never log request bodies, bind values, hashes or session tokens in the feature. In verification, use existing DB logging only if it does not record credential-bearing bind values; parameterization does not redact database diagnostics by itself.

## Database

No migration or seed changes. Use the existing `users.password_hash` (`TEXT NOT NULL`) and pgcrypto from [001_auth.sql](../db/migrations/001_auth.sql), matching the [seed’s bcrypt cost 10](../db/seeds/001_auth.sql) and Slice A’s login verifier.

In the Profile service, execute one parameterized, autocommitted `UPDATE` at PostgreSQL’s default `READ COMMITTED` isolation. Bind actor ID, current password and new password separately. The predicate matches `id` to the authenticated actor and requires `password_hash = crypt(current password parameter, password_hash)`; the assignment computes `crypt(new password parameter, gen_salt('bf', 10))`. Use the affected-row count rather than returning the hash. Never store plaintext or do a separate verify-then-write outside the update.

When competing requests try to change the same row, PostgreSQL waits on the row and rechecks the predicate against the committed version. After the winning change invalidates the old password, the other request cannot apply a conflicting update using that password. An accepted same-password change deliberately leaves that password valid. Wrong current password and definite SQL write failures leave the hash unchanged. A lost response or connection after a possible commit is unconfirmed, not proof that the old hash remains; do not automatically resubmit.

After the committed update affects one row, call the existing best-effort `audit(actorId, 'password.changed')` once, with no other data. No event on rejected or unsuccessful writes. Use the helper’s failure isolation: an audit sink failure does not undo the hash update or change the `204`. Do not modify sessions or users’ other columns.

## UI

Replace only the Change password placeholder in the existing [Profile page](../client/src/pages/Profile/ProfilePage.tsx) with a separate `ChangePasswordForm`. Use the mockup’s vertical field stack, left-aligned Update password button and existing card, layout and theme styles. Keep the form independent of Personal details, including its loading, draft, errors and submit state. Retain the existing narrow-screen card stacking.

| Label                | Type       | `autocomplete`     |
| -------------------- | ---------- | ------------------ |
| Current password     | `password` | `current-password` |
| New password         | `password` | `new-password`     |
| Confirm new password | `password` | `new-password`     |

- Show “At least 4 characters.” Use visible labels, normal keyboard order and focus indicators, associated hints and field errors, and announced pending/error/success feedback. Allow paste and password managers. No strength indicator or composition hints.
- Apply the API rules to the values supplied by the password inputs. Do not use a native length constraint as a proxy for code-point or byte counts, or add normalization to the browser's native password-control behavior. Require exact confirmation locally. Send only `{ currentPassword, newPassword }` as JSON. Keep values local to the form only; never write them to URLs, Web Storage or shared state.
- Add the password endpoint path to client API constants. The [existing API helper](../client/src/lib/api.ts) returns `undefined` for both a real `204` and some unexpected `2xx` responses (e.g. `200` with no `data` or malformed JSON). Add an opt-in `expectedStatus: 204` mode to `api` that uses the same request and error handling and `credentials: 'include'`, does not follow redirects for this request, and only resolves on `204` without parsing a body. Reject other `2xx` as unexpected, even when their JSON looks valid. Leave ordinary `api` and `apiBlob` callers unchanged.
- Lock submissions synchronously as well as disabling inputs and the submit button while pending. Ignore completions after unmount, including errors and redirects. Only on confirmed `204`, clear all three fields and announce “Password updated.” Discard field values when leaving the page.
- Match both status and exact contract message for `401`: mark Current password incorrect and stay on the form for `Current password is incorrect`; for `Not logged in`, follow CMP-16 and replace navigation to `/login`. A malformed or unknown `401` does neither. Show safe validation feedback for a recognized `400` rejection. For network errors, unexpected statuses/errors and malformed responses, say “Could not confirm the password change” rather than claiming failure to write or success. Keep the draft local on rejection or unconfirmed completion until the user edits, submits again explicitly or leaves. Never retry automatically or affect the Personal details form’s state.

## Acceptance criteria

Use the existing `node:test` and `node:assert/strict` setup. Follow the [Profile integration test](../server/src/modules/profile/profile.test.ts) pattern: a disposable schema per suite, scoped connection URL, auth migration, test-owned accounts with bcrypt fixtures, an ephemeral HTTP listener and cleanup of server, pools and schema. The existing CMP-16 test only checks that pgcrypto is installed, because its queries never call it. For CMP-17, discover the installed extension namespace via `pg_extension` / `pg_namespace` and create thin invoker-rights `crypt(text, text)` and `gen_salt(text, integer)` wrappers in the disposable schema that explicitly call the extension functions in the correctly quoted namespace. Keep **only the fixture schema** on the application connection’s search path; do not append `public` or another application schema or change the existing extension. Check that `users` resolves to the fixture schema and hashing works before any HTTP write. Do not run application seeds or use Dana’s development password. Browser write scenarios use intercepted fictional responses, never the running API.

### Backend

- [ ] Authenticated valid input changes only the actor’s hash and returns empty `204`. Use separate customer and admin actors; neither can select someone else via a query parameter, and a supplied body ID or role is rejected. Missing or unknown stub actor gets the shared `401`, with no change.
- [ ] Four-character lowercase-only passwords work; shorter new passwords fail. No uppercase, lowercase, digit or special-character requirement. A valid short current password works. Reusing the same password works and still generates a fresh salt.
- [ ] Use UTF-8 fixtures at exactly 72 bytes and one byte over (including multibyte characters). Supplementary characters count as one code point each; three code points fail even when their UTF-16 length exceeds four. Reject NUL, lone high/low surrogates, blank values and malformed bodies; accept valid pairs and preserve spaces, case and composed/decomposed forms exactly. A legacy current password longer than 72 bytes verifies the same way as existing bcrypt login, without app-side truncation.
- [ ] Reject missing keys, unknown keys, wrong types, arrays, scalars, null, malformed JSON and non-JSON content types with the documented `400` envelope and no write.
- [ ] Persisted hashes differ, verify with `crypt` as bcrypt cost 10, and have fresh salts even for repeated identical new passwords. When the new password differs in what bcrypt verifies, the old one no longer matches; the new one does. Wrong current password returns its distinct `401` and leaves the stored hash unchanged.
- [ ] Two overlapping requests using the same old password and proposing different passwords that invalidate it yield one `204` and one wrong-password `401`. The final hash matches only the winner’s new password, and there is one audit event.
- [ ] Each committed write emits one `password.changed` with the actor ID after the write; no event on rejection or definite write failure. Simulated audit sink failure still yields `204` and a persisted change.
- [ ] Success and every error carry `private, no-store`. A forced unexpected parser or DB error returns generic `500`; a definite failed write preserves the old hash. Use fixture errors containing recognizable credential markers to verify that raw parser/DB errors, plaintext, hashes and tokens do not leak into API responses, audit events or application error logs. Verify DB test logging does not record credential parameters.

### Frontend and regression

- [ ] Required fields, four-code-point minimum, NUL/lone-surrogate checks, exact confirmation and UTF-8 boundaries match backend validation. Valid whitespace around nonblank values is preserved. The JSON body contains exactly `currentPassword` and `newPassword`; cookies are included.
- [ ] A confirmed `204` clears all fields and announces success. Test unexpected `200`/other `2xx` (including empty and malformed bodies), redirects, network failures and malformed errors: none is a confirmed success, and none triggers a retry. Wrong-current-password `401`, shared session `401` and malformed `401` each take the specified distinct path.
- [ ] Rapid clicks or Enter during a pending request produce only one POST; inputs cannot be edited. Navigation away discards local values and suppresses stale success, errors and login redirects. Personal details and password submissions do not affect each other.
- [ ] With intercepted responses, verify wide and narrow layouts, tab order, keyboard submission, visible focus, accessible error/status announcements, and paste/autocomplete support. The neighboring security cards remain static.
- [ ] Preserve the existing 65 server and 44 client tests (109 baseline tests) and pass the additional CMP-17 coverage. No new testing library, no writes to original application data.

### Deferred real-session integration

- [ ] With real `sid` auth and the stub disabled or removed, a valid session changes only its owner’s password; missing, expired and revoked sessions cannot change it. Verify locked-user behavior (the reviewed Slice A revision rejects sessions for users who are not active) and no write/audit on rejection.
- [ ] Verify a successful real login with the new password and rejection of the old one after changing to a different password that invalidates it. Verify how existing sessions behave under the policy agreed with Slice A.
- [ ] With the stub disabled or removed, a valid write from the supported frontend origin succeeds, and a cross-origin CSRF attempt is rejected without changing the hash or emitting an audit event. Test the agreed policy; the current CORS middleware supplies allowlist headers but is not itself a server-side origin rejection policy. Do not infer real-session protection from stub tests.

## Open questions

- Confirm with Slice A which real-session revision and CSRF policy will be used for credentialed writes (supported origins, cookie attributes and any origin or token check), and who owns any shared changes. The current checkout has the `DEV_USER_ID` stub; the reviewed unmerged revision uses real `sid` sessions without the dev fallback described in the older shared notes. Neither auth path changes in CMP-17.
- During real-session integration, verify that any shared middleware added between the password parser and the Profile router (such as cookie parsing) does not forward credential-bearing errors to the central logger. Errors raised in that interval are outside the parser and authenticated-route handlers.
- Confirm with Slice A what should happen to existing sessions after a password change. Until a shared decision is made, leave sessions and cookies untouched. Any invalidation, forced logout, rate limiting or lockout policy belongs to separate work, not CMP-17.
