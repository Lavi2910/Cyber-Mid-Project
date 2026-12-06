# Spec: Tickets API

- **Owner:** Noam (slice D)
- **Status:** Draft
- **Jira:** CMP-19

## Goal

Customers can list, open and reply to their own support tickets. Admins can read and reply to any ticket from the Admin inbox using the same detail and reply endpoints.

## Out of scope

- Database migration and seed (CMP-18).
- Support and Admin UI, the Admin inbox list endpoint, and attachments.
- Ticket status changes and the implementation of the shared audit helper.

## API

All four endpoints run `requireAuth` and take the caller's identity and role from `req.user`. Response fields use camelCase and timestamps use ISO 8601. A message has the shape `{ id, authorName, isStaff, body, createdAt }`, where `authorName` is the author's display name.

| Method and route                 | Request                         | Success response                                                               |
| -------------------------------- | ------------------------------- | ------------------------------------------------------------------------------ |
| `GET /api/tickets`               | —                               | `200` with `{ data: [{ id, subject, status, updatedAt }] }`                    |
| `POST /api/tickets`              | `{ subject, body, requestId? }` | `201` on creation or `200` on replay, with `{ data: { id, subject, status } }` |
| `GET /api/tickets/:id`           | —                               | `200` with `{ data: { id, subject, status, messages } }`                       |
| `POST /api/tickets/:id/messages` | `{ body, requestId? }`          | `201` on creation or `200` on replay, with `{ data: <message> }`               |

- List only tickets owned by the caller, including when the caller is an admin. Order by `updatedAt` descending, with descending IDs to break ties. Return `{ data: [] }` when the caller has no tickets.
- Open the new ticket as the caller with status `open` and save its first message in the same operation. For each message, derive `author_id` and `is_staff` from the authenticated caller.
- If supplied, `requestId` must be a UUID v4. Reuse it to retry an unchanged ticket or reply after a lost response. The caller receives the existing ticket or message and no additional audit event is written. Return `409` when the same caller reuses a request ID with different content in the same operation. Requests without a key keep the original create behavior.
- For detail and reply, allow the ticket owner or an admin. Return messages in chronological order, with ascending IDs to break ties. This draft proposes allowing replies on closed tickets while keeping their status `closed`.
- Return `401` for unauthenticated requests. For authenticated requests, return `400` for a malformed or out-of-range ticket ID or a missing, non-string or whitespace-only required field. Return the same `404` when a valid ticket ID does not exist or the caller cannot access it. Errors use `{ error }` and unexpected failures go through the shared error handler.

## Database

Use the `tickets` and `ticket_messages` tables from CMP-18 and read `users.display_name` for message authors. Use the shared DB helper with parameterized SQL. Scope ticket reads and writes by the caller's access rules.

- Use a DB transaction to create the ticket and first message together. When adding a reply, insert the message and update `tickets.updated_at` from the reply timestamp in the same transaction. A failed write must roll back both changes.
- Unique constraints on `(user_id, creation_request_id)` for tickets and `(ticket_id, author_id, reply_request_id)` for messages scope retries to their caller. Existing tickets and messages can have null request IDs.
- After each successful commit, call the shared `audit()` helper with `ticket.created` or `ticket.replied` and the caller's ID. An audit failure must not change the outcome of the ticket request.
- Register the router in the shared Express app. Keep endpoint registration and authentication middleware in `tickets-routes.ts`, request validation and HTTP responses in `tickets-controller.ts`, and ticket operations, queries and audit calls in `tickets-service.ts`.

## UI

The Support page consumes all four endpoints. The Admin inbox reuses the detail and reply endpoints. CMP-19 contains API work only.

## Acceptance criteria

- [ ] All four routes return `401` without an authenticated user when the development fallback is disabled.
- [ ] A customer sees only their own tickets, newest activity first. A caller with no tickets receives an empty array.
- [ ] Creating a ticket returns `201` with status `open`. Reading it shows the submitted body as its first message, with the caller as author.
- [ ] A customer gets the same `404` for reading or replying to another customer's ticket as for a missing ticket. The denied reply changes no rows.
- [ ] An admin can read and reply to another user's ticket. The response and subsequent detail both show `isStaff: true` for the admin's reply and `isStaff: false` for a customer's reply, regardless of extra client-supplied fields.
- [ ] The detail lists replies oldest first. A successful reply updates the ticket's activity time and affects its position in the owner's list.
- [ ] Under the proposed closed-ticket policy, an authorized reply succeeds and a subsequent read still returns status `closed`.
- [ ] Malformed IDs and missing, non-string or blank required fields return `400` with `{ error }`. Failed writes leave no half-created ticket or reply.
- [ ] Successful writes emit the corresponding audit event. Audit failures do not fail the request.
- [ ] The checks can create their own ticket data once the schema and server are available. They do not require the four design tickets.

## Open questions

- Confirm the proposed behavior for closed tickets. Accept replies without reopening the ticket, consistent with the current API contract, which defines no closed-ticket rejection.

## References

- [Shared API contract](api.md)
- [Database schema](db-schema.md)
- [Authentication and audit contracts](shared-contracts.md)
