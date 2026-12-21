# Spec: CMP-17 — Password change

- **Owner:** Leon (slice C)
- **Status:** Agreed

## Goal

Signed-in users can change their own password from the existing Profile & security page by supplying their current password and confirming the new one.

### Existing project requirements

- CMP-17 calls for the Profile form and `POST /api/profile/password`. The [API contract](./api.md) already names the two request fields and the `204`, `400` and wrong-password `401` outcomes. The [shared contracts](./shared-contracts.md) define authentication, the error envelope and `password.changed`.
- The original [Profile design](../../Bastion-Slice-C-Lab/docs/Profile.dc.html) shows New password, Confirm new password, “At least 4 characters.” and Update password in the Change password card. Four characters is the intentional course-project minimum, not production guidance. Current password is the only field added to the design, because the API requires it.
- Integrate onto verified `main` at `6bd1a5eed7f8010922997c9a8d555a44ab33cc76`, which includes CMP-13 through CMP-16. Recover only the original [PR #17](https://github.com/Lavi2910/Cyber-Mid-Project/pull/17) delta from `fea8f7ba6dd52f87a1f5a1463886fb9c187ee6d0` to `c35afbd064efa8d15bc684ec072964d4cd824bf3`. Do not replay the stacked branch.
- Preserve [CMP-16](./profile.md), [CMP-15](./statements.md) and the [agreed login contract](./auth-login.md). Open [#34](https://github.com/Lavi2910/Cyber-Mid-Project/pull/34) (Home/help search), [#35](https://github.com/Lavi2910/Cyber-Mid-Project/pull/35) (CMP-12 Transfers UI) and [#36](https://github.com/Lavi2910/Cyber-Mid-Project/pull/36) (CMP-23 persistent audit) are not part of the base or dependencies of CMP-17. Preserve the audit helper signature and failure semantics so CMP-23 can swap the sink separately. Recheck shared-file overlap and test totals if main advances before implementation.
- If these PRs land first, reconcile client constants with all three, and parser mounting and server constants with #34. Re-run Profile and audit regressions after #36: it changes the audit sink and its Profile test assertions. Assert one helper call after commit and use the then-current sink to observe it; do not make console output a feature contract.

## Out of scope

- Password resets, composition rules or strength scoring, password history, mandatory rotation and disallowing reuse. No new hashing or testing libraries.
- Session invalidation or rotation, cookie changes, forced logout on success, rate limiting, account lockout, a new CSRF policy, or changes to login behavior. Persistent audit storage belongs to CMP-23.
- AppShell, RequireAuth, unrelated pages, and changes to Personal details. Two-step verification and Active sessions stay static and unavailable.
- Schema, migration, seed and environment changes. Leon confirmed team approval for implementation.

## API

### `POST /api/profile/password`

In the existing Profile router, run the real `requireAuth` guard after `cookieParser`. The guard looks up the `sid` session and requires a matching unexpired row for an active user. An absent, unknown, expired or revoked (deleted) session, or a session for a locked user, fails auth. The controller takes the only actor ID from `authenticatedUser(req).id`. Customers and admins can change only their own password. Do not accept a target ID in the body or path, or use query parameters to select a user. The endpoint accepts `Content-Type: application/json` (including normal media type parameters) and an object with exactly these two fields:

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

The two `401` messages are stable contract values; no new envelope or error-code field. An actor row that disappears after auth also produces a non-match; do not reveal whether the row still exists. Malformed JSON can return `400` before auth, including without a cookie. For requests that reach the router, auth runs before field validation. Send `Cache-Control: private, no-store` on every password POST response, including parser, auth and database errors. Keep the early `/api/profile` header and the existing shared OPTIONS behavior. Return no password, hash or session token, and do not set or clear a cookie.

### Technical decisions: validation and errors

- Reject missing bodies, null, scalars, arrays and objects lacking either own field or containing any additional field (including confirmation, IDs or role). Do not coerce. Like CMP-16, use a narrowly scoped JSON parser that allows syntactically valid scalars through to controller validation without changing parser behavior for any other route. Require JSON rather than accepting a form or text body; keep the existing parser size limit.
- Both values must be strings and must not be empty, whitespace-only, contain NUL or contain an unpaired Unicode surrogate. Use trimming only to detect all-whitespace input; measure and pass the original strings unchanged. Do not trim, normalize, lowercase or otherwise transform accepted values. Do not reuse the Personal details character filter, which rejects additional controls. Valid surrogate pairs are accepted.
- The new password must have at least **four Unicode code points** (not UTF-16 code units or grapheme clusters) and at most **72 UTF-8 bytes**, inclusive. Measure code points by Unicode iteration and bytes with the platform UTF-8 encoder after checking for lone surrogates. Reject over-limit new passwords rather than relying on bcrypt truncation. No composition rules; exact reuse is allowed and still writes a fresh hash.
- The current password has no four-character minimum and no separate 72-byte input cap. [Login](../server/src/modules/auth/auth-controller.ts) uses [`requiredText`](../server/src/lib/validate.ts) to reject missing, blank and NUL values without editing the string, and the [login verifier](../server/src/modules/auth/auth-service.ts) checks `crypt(password, password_hash)`. Send the full current password so short and over-72-byte legacy passwords still verify as they do at login. Do not truncate in the application. The existing parser size limit still applies. Reject unpaired surrogates for this endpoint before UTF-8 conversion; do not change login.
- Agreed session policy: no rotation, invalidation, expiry extension, cookie change or forced logout on success. Both the submitting session and other valid sessions continue to work until ordinarily expired, revoked or rejected by auth. This is a course-project scope decision, not a recommendation for production.

### Middleware and sensitive errors

- [Current order](../server/src/app.ts): CORS (including OPTIONS), early Statements/Profile cache headers, CMP-16’s non-strict JSON parser for Profile PATCH, shared strict JSON parser, `cookieParser`, then the feature routers and central error handler. Add a password-POST-only non-strict JSON parser before the shared parser, without moving auth ahead of cookie parsing or changing the PATCH parser. Accept syntactically valid scalars at parse time and reject them in the controller. Reject missing/unsupported types, including URL-encoded and multipart HTML forms and `text/plain`. Accept normal UTF-8 JSON media type parameters.
- Classify errors at the password parser: bad JSON syntax uses `Invalid JSON`; known request input errors (e.g., unsupported charset/encoding, size limit, bad compression or invalid request size) use `Invalid password change`. Keep the existing JSON size limit. If an aborted request cannot receive a response, still do not write, audit or log its body. Do not classify auth or SQL failures by parser error shape.
- The central handler logs unexpected error objects verbatim. The original patch’s early parser and router-local handlers cannot catch errors from intervening middleware such as the shared JSON parser or `cookieParser`; in particular, cookie parsing may have access to the raw session token. The real `requireAuth` also performs an asynchronous session lookup using that token. A lookup exception is a sanitized `500`, not a missing-session `401`.
- Agreed approach: keep parser input mapping local and put a password-POST-only error boundary after shared middleware/routers and before the central logger. It must cover unexpected errors from the early parser, intervening middleware, real guard and write, including all path variants Express routes to the password handler. Ensure no-store there even if an earlier failure skipped the header, and forward only a fresh fixed-message error with no cause or original properties. Pass unrelated errors through unchanged. No change to the shared auth, CORS or central error policy.
- Do not log raw request bodies, passwords, cookie headers, tokens, hashes, bound parameters or original error objects. The generic app response must not contain them. Check database, proxy and test instrumentation settings where used; SQL parameterization does not redact diagnostics. Do not enable credential-bearing parameter logging or store unredacted browser traces or test failure output containing credentials.

### Browser write protection

- Keep CMP-16’s cookie and CORS policy: a host-only, `HttpOnly`, `SameSite=Lax` cookie with `Path=/` and `Secure` when `COOKIE_SECURE=true`. Use a same-origin or supported same-site frontend/API deployment; use HTTPS with secure cookies in production. A CORS allowlist does not override cookie delivery rules.
- The browser client sends credentialed `application/json` POSTs. A cross-origin JSON POST requires preflight. The existing middleware answers OPTIONS with `204` for both trusted and unlisted origins but grants matching allow-origin, credentials, POST and `Content-Type` only when Origin equals `CLIENT_ORIGIN`. HTML forms and plain text can send simple POSTs without preflight but cannot submit this endpoint’s accepted JSON representation. Do not introduce an alternate representation or method override.
- CORS is browser enforcement, not server-side Origin authorization. A direct authenticated HTTP client is not denied because of its Origin header; `SameSite=Lax` does not distinguish same-site origins on different ports. This policy does not protect against scripts running on the trusted origin. A new server-side Origin or token policy would require separate agreement.

#### Real-browser verification after implementation

1. Use a disposable instance, a fictional account, and a real login-issued cookie. Serve the trusted frontend and API cross-origin but same-site (same scheme and host, different ports); configure the frontend as `CLIENT_ORIGIN`. Observe a successful preflight and the credentialed POST from the real form. Confirm empty `204`, a changed stored hash, one `password.changed` attempt, and login with the new password but not the old one. Use a separate context for the login checks so login’s own session replacement does not affect session-policy assertions.
2. In the same signed-in context, use a controlled, unlisted same-site origin and target the same API with a credentialed JSON POST using fictional values. Confirm OPTIONS lacks permission headers, the browser sends **no actual POST** (network and server observations), the hash is unchanged, and no `password.changed` occurs. A fetch rejection alone or a direct HTTP test is not evidence of the browser blocking the write.
3. Verify valid-session form-encoded, multipart and plain-text submissions cannot update the password or emit the event. Verify real login and password change for other supported deployment topologies as applicable.

## Database

No migration or seed changes. Use the existing `users.password_hash` (`TEXT NOT NULL`) and pgcrypto from [001_auth.sql](../db/migrations/001_auth.sql), matching the [seed’s bcrypt cost 10](../db/seeds/001_auth.sql) and Slice A’s login verifier.

In the Profile service, execute one parameterized, autocommitted `UPDATE` at PostgreSQL’s default `READ COMMITTED` isolation. Bind actor ID, current password and new password separately. The predicate matches `id` to the authenticated actor and requires `password_hash = crypt(current password parameter, password_hash)`; the assignment computes `crypt(new password parameter, gen_salt('bf', 10))`. Use the affected-row count rather than returning the hash. Never store plaintext or do a separate verify-then-write outside the update.

When competing requests try to change the same row, PostgreSQL waits on the row and rechecks the predicate against the committed version. After the winning change invalidates the old password, the other request cannot apply a conflicting update using that password. An accepted same-password change deliberately leaves that password valid. Wrong current password and definite SQL write failures leave the hash unchanged. A lost response or connection after a possible commit is unconfirmed, not proof that the old hash remains; do not automatically resubmit.

After the committed update is confirmed to affect one row, call the existing best-effort [`audit(actorId, 'password.changed')`](../server/src/lib/audit.ts) once, with no other data. On this base the sink writes actor ID and event to the console, not `audit_log`. This is one helper invocation per confirmed write, not a guarantee of durable delivery. No event on rejected or unsuccessful writes. Use the helper’s failure isolation: an audit sink failure does not undo the hash update or change the `204`. Do not modify sessions or users’ other columns.

## UI

Replace only the Change password placeholder in the existing [Profile page](../client/src/pages/Profile/ProfilePage.tsx) with a separate `ChangePasswordForm`. Use the mockup’s vertical field stack, left-aligned Update password button and existing card, layout and theme styles. Keep the form independent of Personal details, including its loading, draft, errors and submit state. Retain the existing narrow-screen card stacking.

| Label                | Type       | `autocomplete`     |
| -------------------- | ---------- | ------------------ |
| Current password     | `password` | `current-password` |
| New password         | `password` | `new-password`     |
| Confirm new password | `password` | `new-password`     |

- Show “At least 4 characters.” Use visible labels, normal keyboard order and focus indicators, associated hints and field errors, and announced pending/error/success feedback. Allow paste and password managers; read the live input values on submit so autofill need not trigger a React change event. No strength indicator or composition hints.
- Apply the API rules to the values supplied by the password inputs. Do not use a native length constraint as a proxy for code-point or byte counts, or add normalization to the browser's native password-control behavior. Require exact confirmation locally. Send only `{ currentPassword, newPassword }` as JSON. Keep values local to the form only; never write them to URLs, Web Storage or shared state.
- Add the password endpoint path and password-specific values to client constants. Main’s [API helper](../client/src/lib/api.ts) already accepts numeric `expectedStatus`; use `expectedStatus: 204` so other `2xx` responses are not treated as success, and do not parse a body on `204`. Use a separate opt-in `rejectRedirects: true` request option that maps to Fetch `redirect: 'error'` only when requested. A redirect must not replay the password body or turn a later `204` into success. Do not couple redirect behavior to expected status or restore the old helper. Preserve ordinary JSON behavior, both existing logout callers, and CMP-15’s `apiBlob` response validation.
- Lock submissions synchronously as well as disabling inputs and the submit button while pending. Ignore completions after unmount, including errors and redirects. Only on confirmed `204`, clear all three fields and announce “Password updated.” Discard field values when leaving the page.
- Match both status and exact contract message for `401`: mark Current password incorrect and stay on the form for `Current password is incorrect`; for `Not logged in`, follow CMP-16 and replace navigation to `/login`. A malformed or unknown `401` does neither. Show safe validation feedback for a recognized `400` rejection. For network errors, unexpected statuses/errors and malformed responses, say “Could not confirm the password change” rather than claiming failure to write or success. Keep the draft local on rejection or unconfirmed completion until the user edits, submits again explicitly or leaves. Never retry automatically or affect the Personal details form’s state.

## Acceptance criteria

Use the existing `node:test` and `node:assert/strict` setup. Adapt the [current CMP-16 integration fixture](../server/src/modules/profile/profile.test.ts): use a disposable PostgreSQL 16 database and schema, the existing auth migration, fictional bcrypt fixtures, real login and an ephemeral HTTP listener. Keep only the fixture schema on its connection search path. If pgcrypto is installed outside it, reuse CMP-16’s thin invoker-rights wrappers pointing at the catalog-discovered, quoted extension namespace; do not add application schemas to the search path or move the extension. Verify table resolution and the verifier before any HTTP write. Tear down the listener, pools and fixture schema/database. Do not seed the CMP-17 fixture from application data. All writes and credential checks, including browser tests, use isolated fictional accounts. No writes to an existing development or shared database.

### Backend

- [ ] Authenticated valid input changes only the actor’s hash and returns empty `204`. Use separate customer and admin actors; neither can select someone else via a query parameter, and a supplied body ID or role is rejected. Log in using the correct portal for each role and use the issued `sid` for password changes; no mocked actor.
- [ ] Missing, unknown, expired, revoked and locked-user sessions return `401 { error: "Not logged in" }` for a valid JSON request, without writing or emitting `password.changed`. Use an issued session subsequently expired, logged out or associated with a user locked after login, as appropriate.
- [ ] Four-character lowercase-only passwords work; shorter new passwords fail. No uppercase, lowercase, digit or special-character requirement. A valid short current password works. Reusing the same password works and still generates a fresh salt.
- [ ] Use UTF-8 fixtures at exactly 72 bytes and one byte over (including multibyte characters). Supplementary characters count as one code point each; three code points fail even when their UTF-16 length exceeds four. Reject NUL, lone high/low surrogates, blank values and malformed bodies; accept valid pairs and preserve spaces, case and composed/decomposed forms exactly. A legacy current password longer than 72 bytes verifies the same way as existing bcrypt login, without app-side truncation.
- [ ] Reject missing keys, unknown keys, wrong types, arrays, scalars, null, malformed JSON, unsupported parser input and form/text media types with the documented `400` envelopes and no write. Confirm malformed JSON can fail before auth, while syntactically valid JSON reaches real auth before controller validation. Preserve Profile PATCH scalar/malformed JSON behavior and other routes’ shared parser behavior.
- [ ] Persisted hashes differ, verify with `crypt` as bcrypt cost 10, and have fresh salts even for repeated identical new passwords. When the new password differs in what bcrypt verifies, the old one no longer matches; the new one does. Wrong current password returns its distinct `401` and leaves the stored hash unchanged. An actor row removed after authentication also returns that generic mismatch without disclosing row existence.
- [ ] Two overlapping requests using the same old password and proposing different passwords that invalidate it yield one `204` and one wrong-password `401`. Use real overlapping writes (coordinate with a fixture row lock and observe both competing updates waiting before releasing it), not just sequential retries. The final hash matches only the winner’s new password, and there is one audit event.
- [ ] Each committed write emits one `password.changed` with the actor ID after the write; no event on rejection or definite write failure. Simulated audit sink failure still yields `204` and a persisted change.
- [ ] Success and every error carry `private, no-store`. Independently force unexpected failures in password parsing, middleware between parser and router (including the cookie-parsing path), the real session lookup and the database write. Assert generic `500`, no `password.changed`, and unchanged hash for definite failures. Include parser-shaped errors outside the parser to rule out misclassification. Use synthetic markers in raw bodies, password/hash diagnostics and session-token fields to assert that API responses and error/audit logs do not include them and only the fresh sanitized error reaches central logging. Verify PostgreSQL statement/error parameter logging and other active diagnostic sinks do not capture the values.

- [ ] Verify new-password login succeeds and old-password login fails after a distinct change that invalidates it under the existing verifier. Use real login for the short and over-limit legacy fixtures and verify the newly stored passwords through login. Under the agreed policy, the submitting and another pre-existing session still work (e.g., on `/api/auth/me`), session rows/expiries are unchanged, and no cookie is set or cleared by the password POST.
- [ ] Compare stored data before and after: only the authenticated actor’s `password_hash` changes on success; other user fields, other accounts’ hashes, sessions and unrelated data are preserved. Do not compare by printing sensitive values.

### Frontend and regression

- [ ] Required fields, four-code-point minimum, NUL/lone-surrogate checks, exact confirmation and UTF-8 boundaries match backend validation. Valid whitespace around nonblank values is preserved. The JSON body contains exactly `currentPassword` and `newPassword`; cookies are included.
- [ ] A confirmed `204` clears all fields and announces success. Test unexpected `200`/other `2xx` (including empty and malformed bodies), redirects, network failures and malformed errors: none is a confirmed success, and none triggers a retry. Wrong-current-password `401`, shared session `401` and malformed `401` each take the specified distinct path.
- [ ] Rapid clicks or Enter during a pending request produce only one POST; inputs cannot be edited. Navigation away discards local values and suppresses stale success, errors and login redirects. Personal details and password submissions do not affect each other.
- [ ] Use a real browser with a disposable API and database for the successful Profile submission, persisted update and login checks. Execute the trusted/unlisted preflight verification above. Use controlled responses only where useful for edge statuses or failure injection; they are not evidence of password persistence or CSRF protection.
- [ ] Verify redirect rejection with a controlled local redirect (including a method-preserving 307 or 308): the redirect destination receives no request or password body, no retry occurs, and the UI does not show success even if the destination would return `204`. Separately prove ordinary JSON behavior, exact numeric expected statuses (including logout’s exact `204`) and PDF downloads are unchanged.
- [ ] On wide and narrow layouts verify tab order, Enter submission, visible focus, associated error/status announcements, paste and password-manager-compatible names and autocomplete attributes. The neighboring security cards remain static. Each form keeps its own draft, errors and pending state; saving Personal details does not write a password, and changing a password does not write contact details or emit `user.updated`.
- [ ] Preserve the **132 server** and **58 client** tests verified passing at `6bd1a5e` with Node 24 and disposable PostgreSQL 16 for server tests; run the added CMP-17 tests, lint, formatting, type checks and the client build. Rebaseline only if main advances. No new test library.

## Approval

Leon confirmed team approval of validation and legacy compatibility, unchanged sessions, CMP-16’s JSON-only browser policy, the endpoint-specific error boundary, independent redirect rejection, and the existing best-effort audit contract. CMP-23 remains separate.

## Implementation sequence

1. Recheck main and shared-file overlap with any newly merged PRs. Port the password-only parts of the original delta, not the old stacked branch.
2. Wire the endpoint and scoped parser/error boundary; reuse the session guard and single atomic write with post-commit audit. Port backend tests to real login and the disposable fixture.
3. Mount the independent password form in the existing card position, scope its styles, and add the request-level redirect opt-in. Port validation and transport tests without changing other callers.
4. Run disposable backend and real-browser verification, including persistence, both origins, session behavior and independent forms; run regressions and project checks.

### Expected implementation files

- Server: [app middleware mounting](../server/src/app.ts), [server constants](../server/src/constants.ts), and the [Profile routes](../server/src/modules/profile/profile-routes.ts), [controller](../server/src/modules/profile/profile-controller.ts) and [service](../server/src/modules/profile/profile-service.ts). Add `server/src/modules/profile/password-change.test.ts`; keep shared auth/CORS/audit implementations unchanged.
- Client: [client constants](../client/src/constants.ts), [API helper](../client/src/lib/api.ts), [Profile page](../client/src/pages/Profile/ProfilePage.tsx) and [Profile CSS](../client/src/pages/Profile/profile.css) with password-only styling. Add `client/src/pages/Profile/ChangePasswordForm.tsx`, `client/src/pages/Profile/password-change.ts`, `client/tests/password-change.test.ts` and `client/tests/api-expected-status.test.ts` for focused coverage without duplicating existing logout/PDF suites.
- No migrations, seed changes, library additions, lockfile changes or shared UI changes are expected.
