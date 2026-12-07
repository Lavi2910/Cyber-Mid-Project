# Spec: Tickets API

- **Owner:** Noam (slice D)
- **Status:** Agreed
- **Jira:** CMP-19

## Goal

Customers can list, open and reply to their own support tickets. Admins can read and reply to any ticket from the Admin inbox using the same detail and reply endpoints.

## Approved policy change — 2026-12-07

The review of Support in PR #10 found that replies still succeed after a ticket is closed. The previous policy allowed authorized replies to closed tickets. Noam approved rejecting them for both customers and admins on 2026-12-07 and authorized proceeding without further team approval. The server now enforces this policy inside the reply transaction.

## Out of scope

- Database migration and seed (CMP-18).
- Support and Admin UI, the Admin inbox list endpoint, and attachments.
- Ticket status changes and the implementation of the shared audit helper.

## API

All four endpoints run `requireAuth` and take the caller's identity and role from `req.user`. Response fields use camelCase and timestamps use ISO 8601. A message has the shape `{ id, authorName, isStaff, body, createdAt }`, where `authorName` is the author's display name.

| Method and route                 | Request             | Success response                                            |
| -------------------------------- | ------------------- | ----------------------------------------------------------- |
| `GET /api/tickets`               | —                   | `200` with `{ data: [{ id, subject, status, updatedAt }] }` |
| `POST /api/tickets`              | `{ subject, body }` | `201` with `{ data: { id, subject, status } }`              |
| `GET /api/tickets/:id`           | —                   | `200` with `{ data: { id, subject, status, messages } }`    |
| `POST /api/tickets/:id/messages` | `{ body }`          | `201` with `{ data: <message> }`                            |

- List only tickets owned by the caller, including when the caller is an admin. Order by `updatedAt` descending, with descending IDs to break ties. Return `{ data: [] }` when the caller has no tickets.
- Open the new ticket as the caller with status `open` and save its first message in the same operation. For each message, derive `author_id` and `is_staff` from the authenticated caller.
- For detail and reply, allow the ticket owner or an admin. Return messages in chronological order, with ascending IDs to break ties. Closed tickets remain readable.
- Accept replies only when the ticket is `open`. For an authorized caller, return `409` with `{ error: "Ticket is closed" }` when the ticket is `closed`, including when it was closed after the caller loaded the conversation. This rule applies to both customers and admins. Do not insert a message, change the ticket status or activity timestamp, or emit `ticket.replied` for a rejected reply.
- Check access before returning the closed-ticket error. A missing or inaccessible ticket must still return the same `404`, without revealing its status.
- Return `401` for unauthenticated requests. For authenticated requests, return `400` for a malformed or out-of-range ticket ID or a missing, non-string or whitespace-only required field. Return the same `404` when a valid ticket ID does not exist or the caller cannot access it. Errors use `{ error }` and unexpected failures go through the shared error handler.

## Database

Use the `tickets` and `ticket_messages` tables from CMP-18 and read `users.display_name` for message authors. Use the shared DB helper with parameterized SQL. Scope ticket reads and writes by the caller's access rules.

- Use a DB transaction to create the ticket and first message together. When adding a reply, insert the message and update `tickets.updated_at` from the reply timestamp in the same transaction. A failed write must roll back both changes.
- Check the ticket status while holding its row lock in the reply transaction, before inserting the message. A reply waiting for a concurrent closure must see the committed closed status and be rejected. No schema changes are required.
- After each successful commit, call the shared `audit()` helper with `ticket.created` or `ticket.replied` and the caller's ID. An audit failure must not change the outcome of the ticket request.
- Register the router in the shared Express app. Keep endpoint registration and authentication middleware in `tickets-routes.ts`, request validation and HTTP responses in `tickets-controller.ts`, and ticket operations, queries and audit calls in `tickets-service.ts`.

## UI

The Support page consumes all four endpoints. The Admin inbox reuses the detail and reply endpoints. CMP-19 contains API work only.

## Acceptance criteria

- [ ] All four routes return `401` without an authenticated user when the development fallback is disabled.
- [ ] A customer sees only their own tickets, newest activity first. A caller with no tickets receives an empty array.
- [ ] Creating a ticket returns `201` with status `open`. Reading it shows the submitted body as its first message, with the caller as author.
- [ ] A customer gets the same `404` for reading or replying to another customer's ticket as for a missing ticket. The denied reply changes no rows.
- [ ] An admin can read another user's ticket and reply while it is open. The response and subsequent detail both show `isStaff: true` for the admin's reply and `isStaff: false` for a customer's reply, regardless of extra client-supplied fields.
- [ ] The detail lists replies oldest first. A successful reply updates the ticket's activity time and affects its position in the owner's list.
- [x] Both an owner and an admin receive `409 { error: "Ticket is closed" }` when replying to a closed ticket. Its messages, status and activity timestamp remain unchanged, and no `ticket.replied` audit event is emitted.
- [x] A reply to another customer's closed ticket still returns `404`, not `409`, and changes no rows.
- [x] If a customer loads an open ticket, it is then closed, and the customer sends a reply, the server rejects it with `409`. The customer can still read the closed conversation.
- [x] If a closure holds the ticket row lock and a reply waits for it, committing the closure causes the waiting reply to return `409` without inserting a message.
- [ ] Malformed IDs and missing, non-string or blank required fields return `400` with `{ error }`. Failed writes leave no half-created ticket or reply.
- [ ] Successful writes emit the corresponding audit event. Audit failures do not fail the request.
- [ ] The checks can create their own ticket data once the schema and server are available. They do not require the four design tickets.

## Scope clarification

Reopening tickets remains out of scope.

## Validation — 2026-12-07

All six Tickets API integration tests passed on a separate local PostgreSQL instance using Node 24. The tests exercise real HTTP requests and SQL, including rejection for owners and admins, unchanged ticket rows and messages, no reply audit event on rejection, unchanged `404` access behavior, and a reply observed waiting on the database row lock until a closure commits. Existing open-ticket reply, input validation, transaction rollback and timestamp checks also passed.

## References

- [Shared API contract](api.md)
- [Database schema](db-schema.md)
- [Authentication and audit contracts](shared-contracts.md)
