# Spec: Support page

- **Owner:** Noam (slice D)
- **Status:** Draft
- **Jira:** CMP-20

Customers can view their support tickets, open a new ticket, and reply to an open conversation at `/support`.

## API and routing

Use the [CMP-19 Tickets API](tickets-api.md) and the shared client API helper. Load the list and selected ticket with the existing GET routes. Send new tickets and replies with the existing POST routes. Refresh the list after a successful write so the latest activity appears first.

Register the page under `RequireAuth`. Connect its navigation through the shared AppShell (CMP-8) once available.

## UI

- Match the attached [Support design in PR #10](https://github.com/Lavi2910/Cyber-Mid-Project/pull/10#discussion_r4817161357). Use the ticket list on the left and the conversation on the right, with the header and New ticket action above. Stack the panels on narrow screens.
- Show each ticket's subject and number, with its activity date or Closed status. Select the newest ticket initially. Show loading, error, and empty states.
- Show the selected ticket's subject, number, status and opening date when the first message provides one. Style staff messages separately from customer messages. Display message bodies as text and preserve line breaks.
- For open tickets, show a reply box and Send. Lock submission while sending and keep the draft if the request fails. For closed tickets, display the conversation without a reply form.
- New ticket opens a dialog with Subject, Message, Cancel, and Create ticket. On success, close the dialog and open the new ticket. Keep the fields on errors so the customer can try again.
- Formatting and Attach file controls are static. File uploads and admin support are separate tasks.

## Acceptance criteria

- [ ] A signed-in customer can open Support, read the selected conversation, and switch tickets.
- [ ] A customer can create a ticket and reply to an open ticket. Successful writes refresh the list.
- [ ] Closed tickets show their conversation with sending unavailable from the Support page.
- [ ] Loading, error and empty states work, and a failed submission preserves its text.
- [ ] The list and conversation are usable on desktop and narrow screens.
