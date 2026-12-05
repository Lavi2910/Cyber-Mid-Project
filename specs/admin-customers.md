# Spec: Admin customers and KPIs

- **Owner:** Noam (slice D)
- **Status:** Draft
- **Jira:** CMP-21

## Goal

An admin can search the customer table and see four summary counts in a dedicated Admin layout.

## Out of scope

- Editing a user or resetting a password. Both controls are static.
- Admin sign-in, the Support inbox (CMP-22) and the Audit log (CMP-23).

## API

Both routes run `requireAuth` followed by `requireAdmin`. Signed-out callers get `401` and signed-in customers get `403`, using the shared `{ error }` format.

- `GET /api/admin/users?q=` returns `200 { data: [{ id, displayName, username, role, status, balanceCents }] }`. The draft proposes listing customer-role users, including locked customers. Search is case-insensitive and matches a literal substring in username, display name or email. Omitting `q` or supplying only whitespace returns the full customer list. An unmatched query returns `{ data: [] }`.
- `GET /api/admin/stats` returns `200 { data: { customers, openTickets, lockedAccounts, transfersToday } }`. Counts cover the whole application independently of the table search.

## Database

Use parameterized reads of existing tables. `balanceCents` is the sum of the customer's account balances, including negative balances. A customer with no accounts has a balance of zero.

| KPI             | Proposed definition                                                     |
| --------------- | ----------------------------------------------------------------------- |
| Customers       | Number of users with role `customer`                                    |
| Open tickets    | Number of tickets with status `open`                                    |
| Locked accounts | Number of customer users with status `locked`                           |
| Transfers today | Number of distinct transfer references with a debit posted today in UTC |

Confirm with Slice B which existing field or rule identifies actual transfers. A negative amount describes the direction of a transaction and is insufficient for classification. Once identified, count each transfer once by reference using the debit timestamp and the proposed UTC reporting day. An internal transfer may produce a debit and a credit with the same reference.

## UI

Use a dedicated Admin layout with the shared theme and a protected admin route. Place four labeled KPI cards above the customer table and its labeled search field. Format balances as currency and keep statuses readable as text. Show loading and retry states for the table and KPIs independently, and distinguish an empty customer list from a search with no matches. Keep **Edit** and **Reset password** visible as disabled controls.

## Acceptance criteria

- [ ] Both endpoints allow an admin and return the expected `401` and `403` for other callers.
- [ ] Search finds customers by username, display name and email. Clearing search restores the list, and an older search response cannot overwrite a newer one.
- [ ] Balances reflect all accounts for each customer and are zero when none exist.
- [ ] KPI counts include locked customers where applicable. An internal transfer counts once, and unrelated debits do not count as transfers.
- [ ] The table and four cards are usable in the Admin layout. Loading, empty and retry states are visible and static controls send no requests.

## Open questions

- Confirm that the table lists customer users and **Locked accounts** counts customer users with status `locked`.
- Confirm Slice B's transfer classification rule and the UTC reporting-day boundary before implementing `transfersToday`.
