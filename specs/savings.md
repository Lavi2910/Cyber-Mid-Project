# Spec: Customer savings

- **Owner:** Noam and Adi (cross-slice: Savings uses Accounts and Transfers)
- **Status:** Agreed

## Goal

A signed-in customer can open and name several savings accounts, fund them from one of their own
current accounts, add money when the selected plan permits it, and redeem the savings back into one
of their own current accounts. A savings account can never be used as the source of an ordinary
money transfer.

## Out of scope

- Interest, changing rates, projected earnings or interest payments.
- Minimums above one cent for Fixed or any minimum opening balance for Flexible.
- Joint savings, beneficiaries, standing orders or scheduled deposits.
- Editing a savings name, plan or maturity date after opening.
- Reopening a redeemed savings account.
- Admin creation or management of customer savings.
- Sending savings money directly to another customer or an external bank.
- Planted vulnerabilities. Those belong on a later `vuln/` branch and must be marked separately.

## Plans

Every savings account has exactly one plan selected when it is opened.

### Flexible

- The customer may add more money at any time.
- The customer may redeem any positive amount up to the current balance.
- A redemption of the full balance closes the savings account.
- Flexible savings have no maturity date or early-redemption penalty.

### Fixed

- A future maturity date is required.
- No additional deposits are allowed after opening.
- Only full redemption is allowed.
- Full redemption before the maturity date charges a 5% penalty.
- Full redemption on or after the maturity date has no penalty.

The early-redemption penalty is calculated in integer cents as 5% of the full savings balance,
rounded up to the next cent. For a balance `B`, the penalty is `(B * 5 + 99) / 100` using integer
division. The amount credited to the current account is `B - penalty`. The penalty is returned in the
API result and is not credited to another customer account.

Maturity is compared using calendar dates in UTC. Redemption is early only when the current UTC
date is before `maturity_date`.

## Names

- The customer can enter a custom name or select a suggested name.
- Suggested names are UI values only: `Car`, `House`, `Education`, `Vacation`, `Emergency`.
- The API receives the final name and does not distinguish a suggestion from custom text.
- Trim leading and trailing spaces.
- After trimming, require 1 to 60 Unicode code points.
- Reject control characters, line separators, unpaired surrogates and NUL.
- Names do not need to be unique. A customer may have two savings accounts named `Car`.

## API

All routes use `requireAuth`, return JSON through the shared `{ data }` and `{ error }` shapes, and
use the customer from the `sid` session. IDs belonging to another customer are reported as `404`
without revealing that the resource exists.

### `GET /api/savings`

Return the caller's active and redeemed savings, newest first by `created_at DESC, id DESC`:

```json
{
  "data": [
    {
      "id": 7,
      "accountId": 14,
      "name": "House",
      "plan": "fixed",
      "maturityDate": "2027-12-31",
      "balanceCents": 250000,
      "penaltyCents": 12500,
      "status": "active",
      "createdAt": "2026-12-22T10:00:00.000Z",
      "redeemedAt": null
    }
  ]
}
```

`maturityDate` is `YYYY-MM-DD` or `null`. `redeemedAt` is an ISO timestamp or `null`. Return an
empty array when the customer has never opened savings.

### `POST /api/savings`

Open a savings account.

Request:

```json
{
  "fromAccountId": 1,
  "name": "House",
  "plan": "fixed",
  "maturityDate": "2027-12-31",
  "initialAmountCents": 50000
}
```

- `fromAccountId`: a positive PostgreSQL integer identifying an active `current` account owned by
  the caller.
- `name`: valid savings name as defined above.
- `plan`: exactly `flexible` or `fixed`.
- `maturityDate`: null for Flexible and a valid future YYYY-MM-DD date for Fixed.
- `initialAmountCents`: a safe non-negative integer. Only Flexible allows zero. Fixed requires at least one cent.

Return `201 { data: { savings, ref } }`, where `savings` has the same shape as a list item and `ref`
is the transaction reference. When the opening amount is zero, no transaction rows are written and
`ref` is `null`.

Reject invalid fields with `400`. Return `404 Account not found` when the funding account is missing,
belongs to another customer or is not an active `current` account. Return `400 Insufficient funds`
when the current account cannot fund the opening amount.

### `POST /api/savings/:id/deposits`

Add money to an active Flexible savings account.

Request:

```json
{ "fromAccountId": 1, "amountCents": 10000 }
```

- The funding account must be an active `current` account owned by the caller.
- `amountCents` must be a positive safe integer.
- Return `201 { data: { ref, currentBalanceCents, savingsBalanceCents } }`.
- Return `409 Savings does not accept deposits` for a Fixed savings account.
- Return `409 Savings is redeemed` for a redeemed savings account.
- Return `400 Insufficient funds` when the current account cannot fund the deposit.

### `POST /api/savings/:id/redemptions`

Redeem savings into an active current account owned by the caller.

Flexible request:

```json
{ "toAccountId": 1, "amountCents": 10000 }
```

Empty Flexible closure uses `{ "toAccountId": 1, "closeEmpty": true }` after confirmation. Under lock, require an active Flexible plan with zero balance and no amount. Return 409 for a changed balance. Record closure as redeemed with null ref and no money movements.

Fixed request:

```json
{ "toAccountId": 1, "expectedPenaltyCents": 12500 }
```

- `toAccountId` must identify an active `current` account owned by the caller.
- Flexible requires a positive safe `amountCents` no greater than the savings balance.
- Savings list and opening responses include server-calculated `penaltyCents` (zero unless active and early). Use UTC on the server for both preview and execution. Fixed requires the confirmed `expectedPenaltyCents`. Recalculate after locking. On mismatch return 409 without writes, refresh and require new confirmation.
- Fixed rejects `amountCents` and always redeems the full balance.
- A full redemption marks the savings as `redeemed` and sets `redeemed_at`.
- A partial Flexible redemption keeps it active.
- Return `201` with:

```json
{
  "data": {
    "ref": "TX-...",
    "redeemedCents": 250000,
    "penaltyCents": 12500,
    "creditedCents": 237500,
    "currentBalanceCents": 718720,
    "savingsBalanceCents": 0,
    "status": "redeemed"
  }
}
```

- Return `409 Savings is redeemed` when it was already redeemed.
- Return `400 Amount exceeds savings balance` for an excessive Flexible redemption.
- Return `400 Fixed savings must be redeemed in full` if an amount is sent for Fixed savings.

### Ordinary transfers

`POST /api/transfers` accepts only an active `current` account as `fromAccountId`. A savings or
credit-card source returns `400 Invalid source account type`. The Transfer page shows only active
current accounts in its source selector. This validation is required on the server even when the UI
already filters the list.

An ordinary transfer cannot target a savings or credit-card account. It returns
`400 Invalid destination account type`. Money is added to savings only through the dedicated Savings
page and deposit endpoint, so ownership and plan rules cannot be bypassed with an account number.

## Database

Add a new numbered migration. Do not edit existing migrations.

Create `savings`:

| Column          | Type                                       | Rule                           |
| --------------- | ------------------------------------------ | ------------------------------ |
| `id`            | `INTEGER GENERATED BY DEFAULT AS IDENTITY` | Primary key                    |
| `account_id`    | `INTEGER NOT NULL REFERENCES accounts(id)` | Unique                         |
| `name`          | `TEXT NOT NULL`                            | Validated by the API           |
| `plan`          | `TEXT NOT NULL`                            | `flexible` or `fixed`          |
| `maturity_date` | `DATE`                                     | Required when plan is `fixed`  |
| `status`        | `TEXT NOT NULL DEFAULT 'active'`           | `active` or `redeemed`         |
| `created_at`    | `TIMESTAMPTZ NOT NULL DEFAULT now()`       |                                |
| `redeemed_at`   | `TIMESTAMPTZ`                              | Set only after full redemption |

Database checks enforce valid plan/status values, Fixed requiring a maturity date, active rows
having no `redeemed_at`, and redeemed rows having a `redeemed_at`.

Each savings also has one `accounts` row with the same owner, type `savings`, a unique Bastion
account number and its current balance. The server obtains the next `accounts` identity value inside
the opening transaction and derives the number as `099-` plus that id padded to six digits. It then
inserts the account using that id. Refuse creation if the id no longer fits six digits.

The existing seeded savings account receives a matching Flexible savings row in a seed update. Its
name is `Savings`, it has no maturity date and remains active.

Redeemed account rows and their transaction history are retained. Full redemption changes the
internal account type to `redeemed_savings`. `GET /api/accounts` excludes that internal type so the
account does not remain on the Dashboard or in ordinary account selectors.
`GET /api/savings` continues to return them for savings history.

## Transactions and atomicity

Opening with money, depositing and redeeming each run in one database transaction. Lock all affected
account rows in ascending `accounts.id` order before checking balances or writing. A failure rolls
back balances, savings status and transaction rows together.

- Opening amount or later deposit: debit the current account and credit the savings account.
- Flexible redemption: debit the savings and credit the current account by the same amount.
- Early Fixed redemption: debit the full savings balance and credit the current account with the
  balance minus the penalty.
- Mature Fixed redemption: debit and credit the full balance with zero penalty.
- Both account transaction rows share one random `TX-<UUID>` reference and one timestamp.
- Use category `Savings` and descriptions that identify opening, deposit, redemption and any
  early-redemption penalty.
- All amounts and balance arithmetic use integer cents and PostgreSQL `BIGINT`.

Savings operations do not use or consume the ordinary transfer daily limit. They only move money
between accounts owned by the same customer.

Audit successful committed actions once, after commit:

- `savings.opened`
- `savings.deposited`
- `savings.redeemed`

Add these event names to the shared audit contract. Rejected or rolled-back actions are not audited.

## UI

Add `/savings` under `RequireAuth` and a **Savings** link in the AppShell.

The page includes:

- Active savings cards showing name, plan, balance and maturity date or `No maturity date`.
- A separate redeemed history section.
- Loading, empty, malformed-response and retry states.
- An **Open savings** action with:
  - custom name input and suggested-name buttons;
  - Flexible or Fixed selection with a plain-language explanation;
  - show a required future date for Fixed and clear and hide it for Flexible;
  - use a themed calendar dialog with month navigation, year selection, selected day highlighting and disabled dates through today (UTC);
  - funding current-account selector;
  - "Savings amount (USD)" for Fixed and "Opening amount (USD)" for Flexible, with zero allowed only for Flexible;
  - confirm the name, funding account, plan, amount, maturity and applicable early penalty in a dialog before opening.
- Flexible active savings actions: **Add money** and **Redeem**. Replace Redeem with **Close savings** at zero balance.
- Fixed active savings action: **Redeem in full** without an amount input.
- Before early Fixed redemption, show the exact balance, 5% penalty and net amount and require an
  explicit confirmation in a modal dialog styled like Support, with Cancel and Redeem actions.
- Disable repeated submission while a money operation is pending. Preserve entered values after a
  confirmed failure. Treat an uncertain network result as uncertain and require reloading balances
  before another submission. If a write loses its response, returns a server error or cannot be verified, show a warning and a Reload balances button. Keep actions unavailable until both savings and current accounts reload successfully.
- Validate the returned savings and reference on opening, and the reference, balances and redemption breakdown on money movements. Clear only the affected amount after verified success.
- Test mature redemption, concurrent redemption, deposits by another customer and operations after closure.
- Refresh accounts and savings after every confirmed operation.

The ordinary Transfer page source selector shows only active current accounts. It never shows
savings or credit-card accounts as a source.

## Server layout

- `server/src/modules/savings/`: routes, controller, service and PostgreSQL integration tests.
- Mount at `/api/savings`.
- Keep routes thin and validate request fields in the controller.
- Use parameterized SQL only.
- Reuse the shared transaction helper and audit helper.

## Client layout

- `client/src/pages/Savings/`: page, small components, response validation and CSS.
- Add API and route constants to the shared constants file.
- Reuse the shared API helper, money formatter and theme variables.
- Keep savings-specific types in the Savings folder unless another feature needs them.

## Acceptance criteria

- [ ] A customer can open multiple Flexible and Fixed savings accounts, including duplicate names.
- [ ] Names accept a valid custom or suggested value and reject empty, over-limit or unsafe text.
- [ ] Only Flexible accepts zero cents and correctly moves a positive opening amount from the caller's
      current account in one transaction.
- [ ] Fixed requires a future maturity date. Flexible rejects any date.
- [ ] Flexible accepts later deposits and partial or full redemption.
- [ ] Fixed rejects later deposits and partial redemption.
- [ ] Early Fixed redemption returns the full balance minus the rounded-up 5% penalty.
- [ ] Fixed redemption on or after maturity returns the full balance with no penalty.
- [ ] Full redemption marks the savings redeemed, hides it from `GET /api/accounts`, retains its
      history and shows it in the Savings page history.
- [ ] Another customer cannot read, fund or redeem the savings, and receives no ownership details.
- [ ] Missing, non-current or foreign funding/destination accounts are rejected without writes.
- [ ] Ordinary transfers reject savings and credit cards as sources in both the UI and server.
- [ ] Ordinary transfers cannot bypass Flexible, Fixed, ownership or redeemed-destination rules.
- [ ] Every money operation writes the expected account history rows with exact integer balances.
- [ ] A failure at any write rolls back balances, status and history together.
- [ ] Concurrent deposits or redemptions cannot overspend, double-redeem or lose an update.
- [ ] Each successful committed action writes exactly one matching audit event; rejected actions do
      not.
- [ ] The Savings page handles loading, empty, error, retry, pending and uncertain-result states.
- [ ] Test empty closure without transfers, stale closure after funding, missing or changed penalty and renewed confirmation at maturity.
- [ ] Early Fixed redemption displays the exact penalty and requires confirmation.
- [ ] Server integration tests, client tests, typechecks, build, lint and format checks pass.

## Team approval

This feature changes Slice B contracts owned by Adi:

- the valid source types for `POST /api/transfers`;
- which savings destinations ordinary transfers may credit;
- the contents of `GET /api/accounts` after redemption;
- the AppShell navigation and account-related UI.

The shared-contract changes were approved for implementation on 2026-12-22.
