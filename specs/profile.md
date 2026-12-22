# Spec: CMP-16 - Profile

- **Owner:** Leon (slice C)
- **Status:** Agreed

## Goal

Signed-in users can view their profile and save changes to their display name and contact details on `/profile`. Recover the original CMP-16 feature from PR #16 by applying only the delta from `5d3bda781f87caf22a5d3ebe268387451c50b418` to `fea8f7ba6dd52f87a1f5a1463886fb9c187ee6d0` onto the verified CMP-15 base, `6b9b916f76ff44f4236dd55c1158405d92a7e2d9`. Do not replay the old stacked branch.

## Out of scope

- CMP-17 password changes: no password form, endpoint, validation or changes to credentials or session lifecycle.
- Avatar uploads, real two-step verification, session listing or revocation, and persistent audit storage.
- Changes to shared auth, CORS, the API helper, AppShell, sidebar, other pages, database schema, seeds or dependencies.

## API

Follow the existing [API](./api.md), [shared contracts](./shared-contracts.md) and [agreed login spec](./auth-login.md). Both routes use the existing `requireAuth`: the `sid` cookie must match an unexpired row in `sessions` for an active user. A revoked session is a deleted row; an absent, unknown, expired or revoked session and a session for a locked user all fail auth. The actor is always `authenticatedUser(req).id`. There is no target ID or role override: customers and admins can only read or update their own profile. Query parameters cannot select a different row.

| Method and path      | Request                                                                          | Success                            |
| -------------------- | -------------------------------------------------------------------------------- | ---------------------------------- |
| `GET /api/profile`   | No body                                                                          | `200 { data: Profile }`            |
| `PATCH /api/profile` | `application/json` object with any of `displayName`, `email`, `phone`, `address` | `200 { data: Profile }` after save |

`Profile` contains exactly `username` and `displayName` (strings), plus `email` and `phone` (required strings) and `address` (a string or null). Include all five keys even when the address is null. Username is read-only. Do not serialize a user row or the auth object directly.

- `400 { error: "Invalid profile update" }` for an invalid PATCH body, field or non-JSON media type. Preserve the original profile-only PATCH parser behavior: syntactically valid JSON scalars reach validation and are rejected; malformed JSON keeps the shared `400 { error: "Invalid JSON" }`. No form or text body handling and no method override. Other routes keep their current JSON parsing.
- `401 { error: "Not logged in" }` if auth fails on a request that reaches the guard. Parsing may reject malformed JSON first, even without a cookie, as it does elsewhere.
- `404 { error: "Profile not found" }` if the authenticated user's row disappears before the profile query. This is not the response for an invalid session or an attempted target selection.
- Unexpected failures use the shared `500 { error: "Something went wrong" }` handler, without SQL details, contact values or stack traces in the response.
- Send `Cache-Control: private, no-store` on Profile GET and PATCH successes and errors, including parser and auth errors. Set it before parsing and auth, following the Statements pattern without changing middleware order for other routes. An authenticated conditional GET returns the current full JSON body with `200`, never `304`; it must still authenticate and read the row. Handle freshness locally to Profile without changing global Express settings.

### Validation

- Require a JSON object with at least one own supported property. Reject arrays, scalars, null, empty objects, and all unknown or immutable keys (including `username`, `id`, `userId`, `role`, `status`, and password fields). Reject the entire PATCH if any field is invalid; do not coerce values.
- Reject NUL, all other C0/C1 control characters, unpaired UTF-16 surrogates, and Unicode line and paragraph separators (U+2028 and U+2029) anywhere in a supplied string, before trimming. Valid supplementary code points are allowed. Trim surrounding whitespace and measure length after trimming in Unicode code points, not UTF-16 code units. Preserve case, interior spacing and punctuation.
- `displayName`, `email` and `phone` are required: null, empty text or text that is blank after valid trimming is invalid. Only `address` accepts null; explicit null, empty text or blank text clears it to SQL NULL. A value containing a forbidden character is invalid even if it would trim to blank. Omitting a field keeps the stored value unchanged, including legacy values that would fail current write validation.

| Field         | Accepted non-null value after normalization                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `displayName` | Nonempty single-line string, at most 100 code points.                                                                                                                                                                                   |
| `email`       | At most 254 code points; exactly one `@`, a nonempty local part, no whitespace, and at least two dot-separated ASCII hostname labels of 1–63 characters. Labels use letters, digits and internal hyphens only. No deliverability check. |
| `phone`       | At most 32 code points; at least one ASCII digit. Allow digits, ASCII spaces, hyphens, periods, parentheses and an optional leading `+`. No country-specific format.                                                                    |
| `address`     | Free-form single-line text, at most 500 code points.                                                                                                                                                                                    |

### No-op and audit behavior

A valid nonempty PATCH whose values already match storage still runs the update, returns the full profile and emits one `user.updated` event. This avoids a separate read to detect no-ops. After a successful database update, call `audit(actorId, 'user.updated')` once with no profile values. The helper writes an `audit_log` row and suppresses persistence failures. A sink failure must not undo the write or turn a successful update into an error. GETs, rejected requests and unsuccessful updates do not emit `user.updated`.

### Browser write protection

- The existing session cookie is host-only (no `Domain`), `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when `COOKIE_SECURE=true`. The deployment must support cookie delivery: use a same-origin frontend or a same-site frontend/API arrangement (e.g., the same scheme and host on different development ports). Use HTTPS and the configured secure cookie in production. An allowed CORS origin alone does not grant cross-site cookie delivery.
- The shared client helper uses `credentials: 'include'` and sends `Content-Type: application/json` for a body. A cross-origin browser JSON PATCH needs a successful preflight; a plain HTML form cannot submit this method and representation. The server's CORS middleware grants credentialed access, `PATCH` and `Content-Type` only when `Origin` exactly matches `CLIENT_ORIGIN`. It answers OPTIONS with 204 even on an unmatched origin, but without the permission headers. In a conforming browser this blocks the actual unauthorized-origin PATCH, not just reading its response.
- CORS does **not** reject a direct authenticated HTTP request based on its `Origin`, and `SameSite=Lax` does not distinguish same-site origins on different ports. The agreed policy relies on browser enforcement, a trusted allowed frontend, no method override and the JSON-only PATCH contract. It is not universal CSRF protection and does not protect against code already running on the trusted origin or possession of a valid session by a direct client.
- CMP-16 preserves the existing cookie and CORS policy and adds no server-side Origin check. A separate team decision would be required to introduce one.

#### Real-browser verification after implementation

1. Use a disposable local or staging instance with a test user and real login. Set up frontend and API on different origins within the same site, with the frontend matching `CLIENT_ORIGIN`. Open browser network tools or capture a browser trace and save a distinct test value from Profile. Confirm successful preflight with the expected permission headers, a credentialed PATCH with `200`, and a fresh GET showing the new value.
2. In the same browser session, use a controlled, unlisted same-site origin (e.g., another port on the same host and scheme). Attempt the same credentialed JSON PATCH to the same API with a different harmless test value. Confirm that OPTIONS lacks allow-origin permission, the browser does not send the PATCH, the server performs no profile update and emits no `user.updated`, and a fresh GET from the supported frontend still shows the first value. This isolates CORS from a cross-site cookie block. A fetch rejection alone, or a non-browser HTTP test, is not evidence that the browser prevented the write.
3. For any other supported deployment topology, confirm real browser login and save there as well.

## Database

The [users schema](../db/migrations/001_users.sql) has `id`, `username`, `display_name`, `email`, `phone` and `address`. `email` and `phone` are `NOT NULL` and never blank; the [users seed](../db/seeds/001_users.sql) gives every user both. `address` is nullable. Do not add email uniqueness.

Select the five public columns by actor ID. After validating the whole PATCH, use one parameterized `UPDATE ... WHERE id = ... RETURNING ...` against that same ID. Assignment columns come only from a fixed mapping of the four mutable keys. Update only supplied columns, including explicit clears; do not read and write back omitted values. Concurrent disjoint PATCHes must both persist. Concurrent writes to the same field use last-write-wins.

## UI

Replace the existing `/profile` placeholder under `RequireAuth` → `AppShell`. Reuse the existing route and sidebar entry, add the Profile API path constant and call it through the shared API helper. Follow the main content of `Profile.dc.html` in the existing Slice C lab (`docs/Profile.dc.html`), using shared theme variables: a Personal details card with a circular initials avatar and responsive field grid, plus adjacent security cards that stack when the shell's content area narrows. Do not copy the mockup sidebar, sample values or security controls.

- Show read-only username, labeled Display name, Email, Phone and Address inputs, and Save changes. A null address renders as an empty string. Display name, Email and Phone are marked required. Derive initials from up to two words of the saved display name without splitting Unicode code points; fall back to the username and then a neutral placeholder.
- Show loading and a retryable load error. Type-check all five response fields at runtime on GET and PATCH; missing or malformed data must not be treated as success. Do not apply write validation to stored response values.
- Validate only changed values using the API rules, so untouched legacy values do not block a partial save. Send only normalized changes, send null to clear the address, show a field error when a required field is cleared, and disable Save when there is no effective change. Do not let the controls silently strip forbidden characters from pasted or dropped text.
- While saving, prevent edits and duplicate submissions, including repeat submits before the disabled control renders. On success, use the PATCH response to refresh the local form baseline, draft and initials, and announce success. On a non-auth failure or malformed success response, retain the draft, report that the save could not be confirmed and allow retry. Ignore stale completions from superseded requests and after unmount, including redirects and error feedback.
- On GET or PATCH `401`, replace history with `/login`, consistent with the customer route guard. Do not show save success, re-submit automatically or keep private form data in the navigated-away view. Test expiration after the page loads but before the save request is authenticated; session revocation after the guard has already accepted a request does not add a new mid-request auth check.
- Use visible labels, keyboard focus and accessible field errors and status announcements. Change password (reserved for CMP-17), Two-step verification and Active sessions are text-only unavailable cards. No fake security state, sample devices, switches or action buttons.
- `RequireAuth` fetches `/api/auth/me` on mount and holds a user snapshot; `AppShell` passes that snapshot through unchanged and does not display the name itself. The Dashboard greeting can still show the previous name during the same guard mount, even after navigating back from Profile. Other mounted guards likewise do not auto-refresh. A fresh guard load fetches the new name. CMP-16 refreshes Profile locally only; any cross-page revalidation through the existing `/api/auth/me` is a separate Slice A/B decision.

## Acceptance criteria

Reuse the existing Node native tests and the [Statements test isolation pattern](../server/src/modules/statements/statements.test.ts): a disposable schema with schema-only search path, migrations and isolated fixtures, an ephemeral HTTP listener, and cleanup of server, pools and schema. Exercise the real login cookie and session rows, never a stub or original application rows. Use client unit tests for parsing and update construction and a real browser for UI and CORS verification.

- [ ] A valid login-issued `sid` can GET and PATCH; successes return only the five public keys and persisted values. For both routes, absent, unknown, expired and revoked cookies and a still-present session for a locked user return the shared 401. Rejected writes change no row and emit no profile audit.
- [ ] Two distinct customers and an admin can each access only their own profile. Query selectors cannot retarget a read or update; body selectors, immutable keys and unknown keys reject the whole PATCH. Other rows and immutable data are unchanged.
- [ ] Reject missing or non-JSON bodies, invalid JSON, arrays, scalars, empty objects, wrong types, blank names, invalid formats, all forbidden Unicode and control cases, and values one code point over each limit. Accept each exact limit after trimming, including supplementary code points where the format permits them. Preserve case and interior formatting. A valid field alongside an invalid one does not write anything.
- [ ] Seeded users have an email and phone and a null address. Explicit null, an empty string and valid whitespace-only text each clear the address to SQL NULL, and are rejected with 400 for `email` and `phone`. Omitted fields, including omitted legacy values, survive. Concurrent disjoint writes to the same profile both persist and a fresh GET contains both.
- [ ] Successful PATCH calls `user.updated` once after the database write, including a valid unchanged PATCH; actor ID is correct and there are no profile values in the event. GET, auth/validation rejection, a missing row and a failed update do not emit it. Simulated sink failure still returns 200 with the update persisted.
- [ ] Profile GET and PATCH successes and errors are private and no-store, including parser failures. Conditional GET with validators (including `If-None-Match: *`) returns current full JSON on valid auth and never bypasses auth or yields 304. Simulated row disappearance returns 404; simulated database failure returns generic 500 with no leaked details.
- [ ] `/profile` uses the existing protected AppShell and sidebar link. A loading state renders until data arrives; a load failure, including malformed data, can be retried. A null address renders empty and stored legacy values remain visible without blocking unrelated edits.
- [ ] Save sends only changed fields; clearing a populated address sends null, clearing a required field shows an error and sends nothing, invalid changes send no request, and unchanged normalized data cannot be submitted. A pending save disables editing and repeat clicks or Enter presses cause only one PATCH.
- [ ] A confirmed save refreshes Profile's local saved values and initials and announces success without requiring navigation. A failed or malformed response preserves the draft and permits retry without falsely confirming or asserting rollback. The mounted guard's snapshot is unchanged; a fresh load can show the new name elsewhere.
- [ ] Delayed or out-of-order completions and completions after leaving the page do not replace newer state, display feedback or redirect. GET 401 and a session expiring between load and save both replace the route with Login; the rejected save is not persisted or audited.
- [ ] At wide content widths the details and security cards sit alongside one another; at constrained shell widths the cards and fields stack with no Profile-induced horizontal overflow. Confirm keyboard focus, labels, field errors and status announcements. The existing fixed-width sidebar remains unchanged; this does not promise mobile behavior beyond the shell. All three security cards are static and unavailable.
- [ ] Complete the supported-origin and unauthorized-origin real-browser checks above with preserved database values and audit behavior.
- [ ] Existing login/logout, Dashboard, CMP-13/14 transaction history and filtering, CMP-15 Statements and PDF downloads, transfers/payees, support and admin behavior remain unchanged. Run existing regression suites and check that no schema, seed, sample data or other route/parser behavior changed as part of integration.

## Integration plan

1. Recover the original Profile module, Profile page and tests from the parent-to-feature delta only. Reconcile its four wiring files against the current server and client. Keep the existing Statement cache header and parser behavior; add only Profile-local server wiring and replace only the existing Profile route placeholder. Keep CMP-17 out of the patch.
2. Replace the old test actor setup with real login/session fixtures and isolated failure cases. Keep the original validation, persistence, audit and client helper coverage; add the missing session and regression coverage above.
3. Run lint, format checks, type checks, client and server suites, and the browser UI and origin checks on a disposable instance. Review the final diff for unrelated changes before preparing an integration PR.

Expected implementation files: `server/src/app.ts`, `server/src/constants.ts`, the three `profile-*.ts` module files and `profile.test.ts` under `server/src/modules/profile/`; `client/src/constants.ts`, `client/src/router.tsx`, the four recovered files under `client/src/pages/Profile/`, and `client/tests/profile-details.test.ts`.
