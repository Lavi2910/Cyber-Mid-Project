# Spec: Admin audit log

- **Owner:** Noam (slice D)
- **Status:** Draft
- **Jira:** CMP-23

## Goal

The shared audit helper saves application events to PostgreSQL. An admin can review recent events and see who performed each action when the actor is known.

## Out of scope

- The CMP-18 migration and wiring new audit calls into other slices.
- Filters, export, and editing or deleting audit entries from the Admin UI.

## API

`GET /api/admin/audit` runs `requireAuth` followed by `requireAdmin`. It returns `200` with `{ data: [{ id, actorUsername, event, createdAt }] }`, newest first, using descending IDs for equal timestamps. `createdAt` is an ISO timestamp. This draft proposes `actorUsername: null` for an anonymous event. An empty log returns `{ data: [] }`.

Unauthenticated callers receive `401`. Authenticated customers receive `403`. Unexpected read failures use the shared error handler and `{ error }` format.

## Database

- Keep the shared signature `audit(actorId: number | null, event: string): Promise<void>`. Replace the stub with a parameterized insert into `audit_log` using the shared database helper and the database timestamp default. Use the event names in the [shared contracts](shared-contracts.md). Store only the actor ID and event name as input.
- Catch insert failures inside `audit()` and report them through the server's logging convention. The helper resolves even if persistence fails, so the caller can complete its request.
- For reads, left join `audit_log.actor_id` to `users.id` so anonymous events stay in the result. Read `users.username` for known actors.

## UI

Add an Audit log view inside the Admin layout from CMP-21. Use the shared client API helper and theme. Show each event name, actor username and time in a readable list. Use a visible label such as **Anonymous** when the username is null. Provide loading, empty and error states with a retry on failure.

## Acceptance criteria

- [ ] Calling `audit()` with a valid actor and with a null actor saves both events.
- [ ] A database insert failure leaves the caller's request outcome intact.
- [ ] Only admins can list events. Signed-out callers get `401` and customers get `403`.
- [ ] Entries are newest first with deterministic ordering for ties. Anonymous entries appear in the same list as named entries.
- [ ] The Admin view shows event, actor and time, and handles loading, an empty log and a failed fetch.

## Open questions

- Confirm the proposed anonymous-event contract. On agreement, record `actorUsername: string | null` in the shared API spec and use **Anonymous** in the Admin view.
- Confirm the view's placement in the Admin layout.
