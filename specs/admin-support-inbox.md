# Spec: Admin support inbox

- **Owner:** Noam (slice D)
- **Status:** Agreed
- **Jira:** CMP-22
- **Approval:** Team approval confirmed by Noam on 2026-12-15; the implementation reuses the shared site theme and existing Admin layout.

## Goal

An administrator can review support tickets from every customer, open a conversation and reply to an open ticket. Staff replies are visible to the customer as staff messages.

## Out of scope

- Customer Support page (CMP-20), Admin customers and KPI cards (CMP-21), and Audit log (CMP-23).
- Creating tickets from the Admin inbox, reopening or closing tickets, assignment, attachments and internal notes.
- Changing the approved CMP-19 policy for closed tickets.

## API

`GET /api/admin/tickets` runs `requireAuth` followed by `requireAdmin`.

- Return `200 { data: [{ id, subject, status, customerName, updatedAt }] }`.
- Include open and closed tickets for all customers.
- Read `customerName` from the ticket owner's `users.display_name`.
- Order by `updated_at DESC, id DESC` so equal timestamps are deterministic.
- Return `200 { data: [] }` when no tickets exist.
- Return `401` for a caller without a valid session and `403` for an authenticated customer.
- Send `Cache-Control: private, no-store` because the response contains customer support data.

The inbox reuses the agreed CMP-19 endpoints:

- `GET /api/tickets/:id` lets an admin read any ticket and returns the conversation.
- `POST /api/tickets/:id/messages` accepts `{ body }` and returns `201 { data: <message> }` for an open ticket. The server derives `author_id` and `is_staff` from the authenticated admin.
- A reply to a closed ticket returns `409 { error: "Ticket is closed" }`. It writes no message, does not update the ticket and emits no `ticket.replied` audit event. Missing or inaccessible tickets still return `404`.
- All `/api/tickets` responses send `Cache-Control: private, no-store`, including conversation details and authentication or validation errors.

All responses use the shared `{ data }` and `{ error }` shapes. Unexpected failures reach the central error handler.

## Database

No schema change. The inbox reads `tickets`, joins `tickets.user_id` to `users.id`, and uses the shared database helper with parameterized SQL. Thread reads and replies reuse CMP-19. A successful reply updates `tickets.updated_at` and emits `ticket.replied` as already defined there.

## UI

Add `/admin/support` as a child of the existing `AdminLayout` from CMP-21. Add a `Support` navigation link after `Customers`; keep `/admin` as the customer directory. Reuse the current admin layout, authentication context, logout behavior and shared theme values rather than creating another shell.

- Show the ticket list and selected conversation side by side when space permits.
- Each list row shows ticket number, customer name, subject, status and last activity. The selected row has a visible indicator and is keyboard accessible.
- Each message shows author, timestamp and a text label for staff messages.
- Show a labeled reply field only for an open ticket. Disable repeat submission while a reply is pending.
- For a closed ticket, show the conversation read-only and a clear `Closed` status. Do not show an active reply form.
- After a successful reply, append the returned message once, keep the ticket selected and refresh the inbox order.
- Leaving the Admin Support page does not cancel a reply already accepted for delivery, but it must stop all follow-up UI updates and inbox refreshes for the unmounted page.
- If a reply fails, preserve its draft and show an error. If only the inbox refresh fails after a successful reply, offer a refresh retry that cannot resend the reply.
- Show distinct loading, empty and retry states for the inbox and conversation. Ignore stale inbox and conversation responses after a newer request or ticket selection.
- Use the shared API helper and validate successful inbox and conversation payloads before rendering them. A `401` redirects to `/admin/login` with history replacement, while a `403` leaves the admin area and redirects home, matching CMP-21.

## Acceptance criteria

- [ ] The Admin inbox endpoint returns tickets belonging to multiple customers with the documented fields in `updatedAt DESC, id DESC` order.
- [ ] An empty database returns `200 { data: [] }`; a caller without a session gets `401`, and an authenticated customer gets `403`.
- [ ] An admin can open any ticket. The ticket owner can also reload the thread and see the admin's reply with `isStaff: true`.
- [ ] The UI permits a reply only while the selected ticket is open. A closed ticket is read-only, and a server-side `409` refreshes or updates the visible closed state without losing the draft.
- [ ] A successful reply appears exactly once and can move its ticket to the top of the inbox. A failed refresh can be retried without resending it.
- [ ] Leaving the page while a reply is pending causes no state updates or follow-up inbox request after the reply finishes.
- [ ] Inbox and thread loading, empty and error states are visible; keyboard users can select a ticket and send a reply.
- [ ] An older thread response cannot replace the conversation for the current selection.
- [ ] Expired sessions and revoked admin access leave the admin area, and malformed successful payloads show the normal error state instead of crashing the page.

## Open questions

None.
