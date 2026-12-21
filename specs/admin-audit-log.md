# Spec: Audit Log

- **Owner:** Noam (slice D)
- **Status:** Agreed
- **Jira:** CMP-23

## Goal

The shared `audit()` helper persists application events in PostgreSQL without breaking the action being audited. An administrator can review the newest audit events and identify the actor when one is known.

## Out of scope

- Adding new audit event names or adding audit calls to features owned by other slices.
- Editing, deleting, exporting or filtering audit records.
- Pagination and retention rules for the first version. The endpoint still applies a fixed safety
  limit to its single newest-first page.
- Admin customers, KPIs and Support Inbox pages (CMP-21 and CMP-22).

## API

`GET /api/admin/audit` runs `requireAuth` followed by `requireAdmin`.

- Return `200 { data: [{ id, actorUsername, event, createdAt }] }`.
- `actorUsername` is the matching `users.username`, or `null` when `actor_id` is null or the actor is unavailable.
- `createdAt` is an ISO 8601 timestamp.
- Order by `created_at DESC, id DESC`.
- Return at most the newest 200 entries so public events such as failed logins cannot create an
  unbounded admin response.
- Return `200 { data: [] }` when the log is empty.
- Return `401` without a valid session and `403` for an authenticated customer.
- Unexpected read failures reach the central error handler and use the shared `{ error }` response.

## Database

Use the existing `audit_log` table from migration `004_support.sql`. Migration
`006_audit_log_order_index.sql` adds an index on `(created_at DESC, id DESC)` so reading the newest
entries remains bounded as the table grows.

Keep the shared signature unchanged:

```ts
export async function audit(actorId: number | null, event: string): Promise<void>;
```

- Replace the temporary console sink with a parameterized insert: `INSERT INTO audit_log (actor_id, event) VALUES ($1, $2)`.
- Let PostgreSQL assign `id` and `created_at` from the table defaults.
- Accept `null` for anonymous or unknown actors.
- Catch insert failures inside `audit()`, report the error with the server's existing error logging convention and resolve. An audit failure must never change the HTTP response or transaction outcome of the action being audited.
- Do not place audit writes inside a feature's business transaction. Call `audit()` only after that transaction commits, as the existing ticket service does.
- For the Admin read, left join `audit_log.actor_id` to `users.id` so anonymous entries remain visible.
- Use the audit ordering index for the newest-first query; the response limit must not require sorting
  the entire table.

## UI

Add an Audit Log page inside the Admin layout from CMP-21 and use the shared client API helper and theme.

The page lives at `/admin/audit` and the Admin navigation label is **Audit log**.

- Show event, actor and time for every entry.
- Display `Anonymous` when `actorUsername` is null.
- Render the exact stored event name; the first version does not translate or edit event values.
- Show loading, empty and error states, with a retry after a failed read.
- Do not optimistically create or modify audit rows in the client.

## Acceptance criteria

- [ ] `audit(validUserId, event)` saves one row with that actor and event.
- [ ] `audit(null, event)` saves one row whose `actor_id` is null.
- [ ] Audit SQL is parameterized and uses the database default timestamp.
- [ ] If the insert fails, `audit()` resolves and the action being audited keeps its original success or failure outcome.
- [ ] Only an admin can list the audit log. A caller without a session gets `401`, and an authenticated customer gets `403`.
- [ ] The endpoint returns named and anonymous entries together in `createdAt DESC, id DESC` order and returns an empty array when appropriate.
- [ ] The endpoint returns no more than the newest 200 entries when the table is larger.
- [ ] A migration adds the `(created_at DESC, id DESC)` audit ordering index.
- [ ] The Admin page shows event, actor and time, renders `Anonymous` for a null actor, and provides loading, empty, error and retry states.
- [ ] Tests cover successful named and anonymous inserts, a failed insert that does not reject, authorization, deterministic ordering and the empty response.

## Decisions

- `actorUsername` is `string | null`; a null actor is shown as **Anonymous**.
- The Admin route is `/admin/audit` and its navigation label is **Audit log**.
- Retention and pagination are deferred until the course dataset grows beyond a small development log.
