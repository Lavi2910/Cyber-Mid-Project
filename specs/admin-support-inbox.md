# Spec: Admin support inbox

- **Owner:** Noam (slice D)
- **Status:** Draft
- **Jira:** CMP-22

## Goal

An admin can see support tickets across customers, open a conversation and send a reply that appears to the customer as a staff message.

## Out of scope

- Customer Support page (CMP-20), Admin layout and KPIs (CMP-21), and Audit log screen (CMP-23).
- Ticket creation from the inbox, status changes, attachments, and assignment.

## API

`GET /api/admin/tickets` runs `requireAuth` followed by `requireAdmin`. It returns `200` with `{ data: [{ id, subject, status, customerName, updatedAt }] }`, including open and closed tickets across customers. Sort by newest activity first and descending ID for ties. An empty inbox returns `{ data: [] }`. Return `401` for unauthenticated callers and `403` for authenticated customers, using the shared `{ error }` format.

Reuse [CMP-19](tickets-api.md) for the thread and reply:

- `GET /api/tickets/:id` loads the selected conversation. An admin can read any ticket.
- `POST /api/tickets/:id/messages` takes `{ body }` and returns `201` with the saved message. CMP-19 derives `is_staff` from the authenticated role and returns it as `isStaff`. Its normal update and audit behavior applies.

## Database

The list reads `tickets` and joins `tickets.user_id` to `users.id` for `customerName` from `users.display_name`. It uses the shared DB helper and the schema from CMP-18. Writes go through CMP-19.

## UI

Add a Support inbox view inside the Admin layout from CMP-21. Use shared theme variables and reuse the conversation and reply presentation from CMP-20 where practical.

- Show a ticket list and the selected conversation side by side where space permits. List rows show the ticket number, customer, subject, status and last activity. Use a visible selection indicator and keyboard-accessible controls.
- Show the author and timestamp for each message, with a text label for staff messages. Give the reply field a visible label and prevent repeat submissions while a reply is pending.
- Follow the CMP-19 reply policy for closed tickets. Under the draft policy, a staff reply leaves the ticket labeled **Closed**.
- On success, show the saved reply, keep the ticket selected, and refresh the list. On failure, preserve the reply text and show the error. If only the list refresh fails, allow a refresh retry without resending the reply.
- Show loading, empty and retry states for the list and thread. Keep the thread tied to the current selection when requests finish out of order.

## Acceptance criteria

- [ ] The inbox list returns tickets from multiple customers in newest-activity order, with customer names and the agreed response fields. An empty inbox returns an empty array.
- [ ] Signed-out callers get `401` and customers get `403` from the admin list endpoint.
- [ ] An admin can select a customer ticket and post a reply. The admin and ticket owner can both see it marked as staff when they reload the thread.
- [ ] A successful reply appears once and updates the list order. A failed reply preserves the draft. A failed list refresh can be retried independently.
- [ ] Loading, empty and error states are visible, and keyboard users can select a ticket and send a reply.

## Open questions

- Confirm the inbox navigation and exact visual details when the Admin layout and design are available.
