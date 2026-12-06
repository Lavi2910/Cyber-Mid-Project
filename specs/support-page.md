# Spec: Support page

- **Owner:** Noam (slice D)
- **Status:** Draft
- **Jira:** CMP-20

## Goal

Customers can find their support tickets, follow conversations with staff, reply, and open a new ticket from `/support`.

## Out of scope

- Ticket database and API implementation (CMP-18 and CMP-19).
- Admin inbox, ticket status changes, and file uploads. **Attach file** is a static control in this release.

## API

Use the shared client API helper at `client/src/lib/api.ts` and the [Tickets API contract](tickets-api.md).

| Endpoint                         | Used for                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `GET /api/tickets`               | Load the customer's ticket list in activity order and refresh it after writes |
| `GET /api/tickets/:id`           | Load the selected ticket and its message thread                               |
| `POST /api/tickets`              | Create a ticket from `{ subject, body }` and select the returned ID           |
| `POST /api/tickets/:id/messages` | Send `{ body }` and show the returned message in the thread                   |

## Database

The page works with tickets and messages through CMP-19.

## UI

Render `SupportPage` from `client/src/pages/Support/` at the protected `/support` route inside the shared AppShell (CMP-8). Use the shared typography, color and spacing variables. Until CMP-8 lands, register Support under the existing protected layout and move it under AppShell when that layout becomes available. The narrow layout applies to the Support content pane. AppShell navigation on mobile is outside the scope of CMP-20.

- **Ticket list.** Place it on the left on desktop. Show the ticket number, subject, status and last activity, and distinguish the selected row visually and for assistive technology. Select the newest ticket on initial load. Clicking the selected ticket reloads its conversation and the ticket list while keeping the selection, reply draft and current messages visible. On a narrow content area, stack the list above the thread.
- **Thread.** Show the selected ticket's subject and status, then messages oldest first with author and timestamp. Identify staff messages with a text label. Render message bodies as plain text and preserve line breaks.
- **Reply.** Place a labeled text area and send button under the thread. Reject whitespace-only replies and disable repeat submission for the same ticket while sending, including after switching threads. On success, append the returned reply, clear the input and refresh the list so the ticket can move to the top. Keep the selected ticket open. On failure or after a 15-second client timeout, keep the text and show an inline error so the user can retry.
- **New ticket.** Open a keyboard-accessible dialog with labeled **Subject** and **Message** fields, **Cancel**, and a submit action. Require both fields and prevent repeat submission while pending. Customers can dismiss the dialog while the request is pending. On success, refresh the list, and open the new thread if the dialog was still open or announce the result if it was dismissed. On failure, keep both fields available for retry and show the error even if the dialog was dismissed.
- Support requests time out after 15 seconds. Keep the draft or last loaded conversation on timeout and allow retry. Keep the request ID for an unchanged, unconfirmed submission across reloads in the same tab. Store only a fingerprint of the submission and its request ID, scoped to the signed-in account and operation.
- Treat an unreadable or invalid response as a failed request. If the API returns `401`, close the Support page and redirect to sign-in.
- **Attach file.** Show the label as a disabled control next to the reply box. It opens no picker and makes no request.
- **Closed tickets.** Follow the [CMP-19 reply policy](tickets-api.md). Under the draft policy, sending a reply keeps the ticket labeled **Closed**.
- **Loading and errors.** Show separate loading and retry states for the list and thread. With no tickets, show an empty state and keep **New ticket** available. When switching tickets, show only the current selection's thread even if an earlier request finishes later. If a write succeeds and the subsequent list refresh fails, show the refresh error separately from the write result.

## Acceptance criteria

- [ ] A signed-in customer reaches `/support` from the AppShell and sees the list on the left and conversation on the right at desktop widths.
- [ ] Initial load selects the newest ticket. Selecting another row displays the matching thread, including when responses arrive out of order.
- [ ] The thread identifies staff replies in text and shows messages in chronological order.
- [ ] A successful reply appears once, clears its input, and refreshes ticket order. A failed reply keeps the input and reports the error.
- [ ] A customer can open, fill, cancel and submit the **New ticket** form using the keyboard. Success opens the new ticket. Failure preserves the draft.
- [ ] Loading, empty and error states are visible. A failed list refresh after a successful write offers a refresh retry without sending the write again.
- [ ] **Attach file** is visible and inactive. The list and thread remain usable with a narrow content area.

## Open questions

- Confirm the final visual details against the Support design when it is available. The CMP-20 screenshot defines the layout and controls but shows the Jira work item rather than the Support screen.
