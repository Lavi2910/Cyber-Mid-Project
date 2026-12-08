# Spec: CMP-16 — Profile

- **Owner:** Leon (slice C)
- **Status:** Draft

## Goal

Signed-in users can view their profile and save changes to their display name and contact details on `/profile`.

## Out of scope

- CMP-17 password changes, including the password form and endpoint.
- Avatar uploads, AppShell or sidebar work, real two-step verification, session listing or revocation, and persistent audit storage.
- Changes to shared auth, CORS, or the database schema and seeds.

## API

Both routes use the existing `requireAuth` middleware and take the actor ID only from `authenticatedUser(req).id`. A customer or admin accesses only their own row; there is no target ID parameter or admin override. Follow the existing [API](./api.md) and [shared contracts](./shared-contracts.md).

| Method and path      | Request                                                                 | Success                            |
| -------------------- | ----------------------------------------------------------------------- | ---------------------------------- |
| `GET /api/profile`   | No body                                                                 | `200 { data: Profile }`            |
| `PATCH /api/profile` | JSON object with a subset of `displayName`, `email`, `phone`, `address` | `200 { data: Profile }` after save |

`Profile` contains exactly `username` and `displayName` (strings), plus `email`, `phone`, and `address` (each a string or null). Include all five keys even when contact values are null. Never serialize a user row or the auth object directly.

- `400 { error: "Invalid profile update" }` for an invalid PATCH body or field; malformed JSON retains shared `400 { error: "Invalid JSON" }` handling.
- `401 { error: "Not logged in" }` follows shared auth. If the authenticated row disappears before the profile query, proposed response: `404 { error: "Profile not found" }`.
- Unexpected database failures use the shared `500 { error: "Something went wrong" }` handler, without SQL details or stack traces.
- Send `Cache-Control: private, no-store` on both routes, including auth, parser and database errors. Apply the header before shared middleware as for statements; a conditional GET still returns the full authenticated response, not a cached profile.

### Proposed validation (not yet agreed)

- Require a JSON object with at least one own supported property. Reject arrays, scalars, null, empty objects and any unknown property, including `userId`, `id`, `role`, `status`, `username`, and `passwordHash`. Reject the entire request if any field is invalid; do not coerce values.
- Reject NUL, other C0/C1 control characters, and Unicode line and paragraph separators (U+2028 and U+2029) anywhere in the raw string before trimming; fields are single-line. Trim surrounding whitespace and measure limits after trimming in Unicode code points. Preserve case, interior spacing and punctuation; do not lowercase email or reformat phone numbers.
- For contacts, explicit null or a string that is empty after trimming clears the field to SQL NULL only if the string contains none of the forbidden characters above. Tabs, newlines and Unicode line and paragraph separators are rejected even in otherwise blank input. Omission leaves the stored value alone. Display name cannot be null or blank.

| Field         | Accepted non-null value after normalization                                                                                                                           |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `displayName` | Nonempty string, at most 100 characters.                                                                                                                              |
| `email`       | At most 254 characters; one `@`, nonempty local part, no whitespace, and a dot-separated domain with valid hostname labels. No deliverability check.                  |
| `phone`       | At most 32 characters; contains an ASCII digit, with optional leading `+` and digits, spaces, hyphens, periods and parentheses. No country-specific length or format. |
| `address`     | Free-form single-line text, at most 500 characters.                                                                                                                   |

### Proposed no-op and audit behavior

A valid nonempty PATCH whose supplied values already match storage still runs the update, returns the full profile and emits one `user.updated` event, like any successful PATCH. This avoids a separate read to detect no-ops. After a successful database update, call the existing best-effort `audit(actorId, 'user.updated')` helper with no contact data. Audit sink failure must not roll back the update or change the response; the helper already suppresses sink errors. Do not audit GETs, rejected requests or unsuccessful updates.

## Database

No migration or seed changes. The existing `users` table in [001_auth.sql](../db/migrations/001_auth.sql) already has `id`, `username`, `display_name`, `email`, `phone` and `address`. The last three are nullable and absent from the [current seed data](../db/seeds/001_auth.sql). Do not add email uniqueness or any other constraints.

Select the five public columns by actor ID. After validating all supplied fields, use one parameterized `UPDATE ... WHERE id = ... RETURNING ...` against that same ID, with assignment columns selected only from a fixed mapping of the four mutable keys. Update only supplied columns (including explicit clears); do not read and write back omitted values. Concurrent PATCHes to different fields must both survive; writes to the same field use last-write-wins.

## UI

Add `/profile` under the existing `RequireAuth` layout, using shared route/API constants and the shared API helper with cookies. Follow the main-content layout of the `Profile.dc.html` reference and use existing theme variables: Personal details card with a circular initials avatar and responsive field grid, plus adjacent account cards that stack on narrow screens. Do not copy the mockup sidebar or sample values.

- The form shows labeled Display name, Email, Phone and Address controls and a Save changes button. Derive the avatar from the first character of up to two words in the saved display name, with a username fallback if the name has no usable initials. Render null contacts as empty strings.
- Show loading, and on load failure show an error with Retry. Parse GET and PATCH data at runtime: require the five keys and their specified types; treat missing or malformed data as an error, not success or an empty profile. Do not apply write validation to previously stored response values.
- Validate only changed fields using the proposed rules before submitting, so legacy stored values do not block unrelated partial updates. Send only changed fields, send null when clearing a contact, and disable Save when there are no changes. While saving, prevent edits and duplicate submissions. On success, replace the form baseline and avatar with returned values and announce success. On failure, retain the draft, show an error and allow retry; a failed or malformed response must not be shown as a confirmed save.
- Redirect to `/login` with history replacement on a GET or PATCH `401`, including after the page guard initially succeeds. Ignore stale completions from superseded requests or an unmounted page, including errors and redirects.
- Use visible labels and focus indicators, logical keyboard order and accessible field errors/status announcements. Two-step verification and Active sessions are text-only cards labeled unavailable; no toggle, fabricated security status, fake devices or logout controls. Reserve the Change password card for CMP-17 with no form or action.
- Keep the saved name local to Profile in CMP-16. Proposed future AppShell integration: revalidate its current user via existing `GET /api/auth/me` after a successful name save instead of changing shared auth types, cookie/session data or adding a new endpoint. The mounted guard currently holds its fetched user snapshot; do not assume it refreshes automatically.

## Acceptance criteria

Use the existing Node native test setup (`node:test` and `node:assert/strict`) and the [statements integration pattern](../server/src/modules/statements/statements.test.ts): a disposable schema with schema-only search path, migrations and isolated fixtures, an ephemeral HTTP listener, and cleanup of server, pools and schema. Never read or modify original application rows in these tests. Cover client parsing and validation with the existing test infrastructure and verify browser interactions and layout manually where needed.

- [ ] With the current `DEV_USER_ID` stub, authenticated GET/PATCH return exactly `{ data: { username, displayName, email, phone, address } }`, and PATCH data matches a subsequent GET. Unset or invalid actor IDs return shared 401s.
- [ ] A second fixture user (including an admin actor) can only read or update their own profile. Supplied query IDs cannot select a target; body IDs, privileged/immutable keys and other unknown keys return 400, and neither account's immutable state changes.
- [ ] Seeded contacts return null. Partial updates preserve omitted values, concurrent disjoint writes both persist, and null, empty and whitespace-only contact inputs clear values. Case and formatting are preserved except for surrounding whitespace.
- [ ] Empty objects, nonobjects, malformed JSON, wrong types, forbidden controls, invalid formats and over-limit fields return 400. Test exact limits and one over. A valid field submitted alongside an invalid one causes no writes.
- [ ] Each successful PATCH, including a valid unchanged submission, calls audit once with the actor ID and `user.updated` after the write. GETs and failed PATCHes do not audit; simulated sink failure leaves a persisted update and a 200 response.
- [ ] Responses on both routes include `Cache-Control: private, no-store` on success and errors, including malformed JSON. Conditional GET does not bypass auth or return 304. Simulated database errors return generic 500 JSON without internal details or an audit event for a failed write.
- [ ] Once real-session auth lands, verify with the dev stub disabled that a valid `sid` can GET and PATCH only its owner and absent, expired and revoked sessions return 401. This verification is deferred to auth integration, not replaced by stub tests.
- [ ] Real-session integration must verify CSRF protection with the dev stub disabled: an authorized PATCH from a supported frontend origin succeeds, while a CSRF attempt is rejected without changing the profile, according to the shared session and CSRF policy.
- [ ] The page guard protects `/profile`; loading and retry states render; null contacts display empty; invalid fields block submission; malformed GET/PATCH responses produce errors. Test a confirmed save with returned values, a failed save with the draft preserved, duplicate submit prevention, stale completion suppression, and login redirects on both GET and PATCH 401s.
- [ ] At wide and narrow widths the cards and controls fit without horizontal overflow. Keyboard navigation, focus, error association and status announcements work; the static cards expose no interactive security actions.
- [ ] Existing auth, transactions, statements and support behavior remains unchanged; run existing regression suites without touching original application data.

## Open questions

- Confirm proposed validation limits/formats, single-line policy, contact clearing semantics, missing-row response and auditing of unchanged PATCHes before marking Agreed.
- With Slice A, confirm when real `sid` auth replaces the stub and what CSRF policy applies to credentialed PATCH across supported frontend/API origins (cookie attributes, allowed origins and any origin/token checks). Preserve current auth/CORS in CMP-16; verify cookie delivery and write protection when integrating real sessions.
- With Slice B, confirm how the future AppShell triggers and consumes `/api/auth/me` revalidation after a save. No cross-slice UI or auth contract change in CMP-16.
