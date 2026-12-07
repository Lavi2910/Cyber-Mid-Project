# Spec: Support page

- **Owner:** Noam (slice D)
- **Status:** Agreed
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
- After a failed reply, refresh the conversation and ticket list to pick up server-side status changes. Keep the draft and original submission error if the refresh also fails. If the refreshed ticket is closed, hide the reply form and keep the submission error visible. This does not change the CMP-19 API policy, which currently permits authorized replies to closed tickets.
- New ticket opens a dialog with Subject, Message, Cancel, and Create ticket. On success, close the dialog and open the new ticket. Keep the fields on errors so the customer can try again.
- Formatting and Attach file controls are static. File uploads and admin support are separate tasks.

## Acceptance criteria

- [x] A signed-in customer can open Support, read the selected conversation, and switch tickets.
- [x] A customer can create a ticket and reply to an open ticket. Successful writes refresh the list.
- [x] Closed tickets show their conversation with sending unavailable from the Support page.
- [x] Loading, error and empty states work, and a failed submission preserves its text.
- [x] The list and conversation are usable on desktop and narrow screens.
- [x] A failed reply refreshes the ticket status; a refreshed closed ticket has no reply form. A failed refresh preserves the draft and submission error.

## Validation results — 2026-12-07

These results cover the UI using Playwright CLI in Edge against the local Vite server with intercepted API responses, including the authenticated-user response. They do not verify database persistence or a real server rejecting closed-ticket replies.

| Scenario                                                      | Result                                                                                                                             |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Open Support and switch between open and closed conversations | Passed; selected conversation changes and closed tickets have no reply form.                                                       |
| Create a ticket                                               | Passed; dialog closes, the new ticket is selected, and the list is fetched again.                                                  |
| Reply to an open ticket                                       | Passed; message appears, draft clears, and the list is fetched again.                                                              |
| Fail ticket creation                                          | Passed; subject and message remain in the dialog.                                                                                  |
| Reject a reply and return a closed ticket on refresh          | Passed with simulated `409`; conversation and list refresh, reply form disappears, and the original error remains visible.         |
| Fail both reply and conversation refresh                      | Passed with simulated `500` responses; draft, conversation and original submission error remain, and Send becomes available again. |
| Loading, empty and failed ticket lists                        | Passed with a delayed response, empty array and simulated `500`, respectively.                                                     |
| Desktop and narrow layout                                     | Checked at 1280×900 and 390×844; narrow panels stack without horizontal page overflow.                                             |

The closed-ticket rejection above is a simulated future server behavior. CMP-19 currently accepts authorized replies to closed tickets, so this PR does not claim that the server enforces closure.

## Review integration notes

- Team approval confirmed by Noam on 2026-12-07.
- CMP-8 is not on `main` yet. After it merges, move the existing Support route into the AppShell children under `RequireAuth`, retaining the authenticated user context forwarded by AppShell. Coordinate that router change with slice B; do not duplicate the sidebar in Support.
