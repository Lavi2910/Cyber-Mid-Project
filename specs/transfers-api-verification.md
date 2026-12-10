# Verification: Transfers API and Payees API (CMP-11)

- **Spec:** `specs/transfers-api.md` (status still Draft, see its review note)
- **Branch:** `feat/cmp-11-transfer-api`, based on `origin/main` (`18002b5`), uncommitted working tree
- **Run on:** 2026-12-10, macOS, Node 24, PostgreSQL 16 (Docker). Review round rerun the same day.

This records how CMP-11 was checked, so reviewers can repeat it. No new library was added.

## Changes after code review (2026-12-10)

| Review item           | Change                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safe-integer balances | `moveMoney` now checks the new balance of **every** account it changes (before, only the source's). An unsafe source or destination balance throws inside the transaction, so the whole transfer is rolled back and the caller gets `500`.                                                                                                                                                           |
| Reference             | `TX-` + `crypto.randomUUID()` instead of `TX-` + 10 digits from `crypto.randomInt`. No schema change; `ref` still has no unique constraint, so uniqueness is negligibly-likely-to-clash, not database-enforced.                                                                                                                                                                                      |
| Daily limit day       | The query now has both bounds: `>= start of UTC day` and `< start + 24 hours`. The day comes from `clock_timestamp()` read once **after** the locks are held, and that same value is written as both rows' `created_at` (before, the day used `now()`, the transaction's start time, and rows used the column default `now()`). A transfer that waits across UTC midnight uses the new day for both. |
| Description `null`    | An explicit `null` is now `400 Invalid description`. Missing, `""` and blank still default to `Transfer`.                                                                                                                                                                                                                                                                                            |

Files changed in this round: `transfers-service.ts`, `transfers-controller.ts`, `transfers.test.ts` and both specs. No migration, seed or other module changed.

## Results

### Automated tests (`npm --prefix server test`, real PostgreSQL)

**26/26 pass** (rerun after the review changes): 5 payees, 15 transfers and the 6 existing tickets tests, including the existing rollback and concurrency tests. Each test file runs the real migrations and seed in its own temporary schema and drops it afterwards.

Run against an isolated, throwaway PostgreSQL 16 container (`tmpfs` data directory, no named volume), not the stopped preview stacks, whose containers and volumes were left untouched.

| Test                                | Covers                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payees: no user                     | `401 { error: "Not logged in" }`                                                                                                                                                                                                                                                                                                    |
| Payees: Dana                        | Her 3 payees in id order, keys exactly `id`, `name`, `accountNumber`                                                                                                                                                                                                                                                                |
| Payees: Yoav and admin              | `[]`; a payee added for Yoav is visible only to Yoav                                                                                                                                                                                                                                                                                |
| Payees: ignored ids                 | `?userId=`, `?user_id=`, `X-User-Id`, `User-Id` do not change the result                                                                                                                                                                                                                                                            |
| Payees: database error              | `500 { error: "Something went wrong" }`, nothing else                                                                                                                                                                                                                                                                               |
| Transfers: no user                  | `401`, no balance or row changes, no audit                                                                                                                                                                                                                                                                                          |
| Transfers: validation (37 bodies)   | Each gets its exact `400` message: bad JSON, arrays, every field missing or of the wrong type, 0, negatives, fractions, `"100"`, `2^53`, `1e300`, `9007199254740993` as JSON text, bad account numbers (including non-ASCII digits and an SQL-looking string), `null`, long or control-character descriptions. No changes, no audit |
| Transfers: refusals                 | Yoav's account as source `404` (also when the destination is that same account), missing id `404`, same account (also with spaces) `400`, unknown `099-999999` `400 Account not found`, balance + 1 cent and the negative credit card `400 Insufficient funds`. No changes, no audit                                                |
| Transfers: daily limit              | Limit 10,000 with 1,000 out at the first instant of today, 3,000 out now, 5,000 in today, 50,000 out one second before today and 40,000 out at the first instant of tomorrow: 6,001 refused, exactly 6,000 allowed, then 1 more refused                                                                                             |
| Transfers: internal, own accounts   | Balances move by 2,500; two rows `-2500`/`+2500` with one `ref` (`TX-` + UUID v4), trimmed description, category `Transfer`, each `balance_after_cents` correct; response is exactly `ref` and `balanceAfterCents`; one audit event with Dana's id                                                                                  |
| Transfers: internal, other customer | Yoav's account credited; default description `Transfer` on both rows                                                                                                                                                                                                                                                                |
| Transfers: external                 | Only Dana's balance changes; exactly one row                                                                                                                                                                                                                                                                                        |
| Transfers: description default      | Missing, `""` and `"   "` each store `Transfer`                                                                                                                                                                                                                                                                                     |
| Transfers: time after lock wait     | A transfer queued 1 s behind a held row lock: both rows share one `created_at`, no earlier than the lock release                                                                                                                                                                                                                    |
| Transfers: unsafe balances          | Destination at `MAX_SAFE_INTEGER - 1` credited 2; a source at `9007199254741000` debited 1 (internal and external): each `500`, every balance and row as before, no audit. Then exactly reaching `MAX_SAFE_INTEGER` succeeds                                                                                                        |
| Transfers: failure part-way         | A test-only constraint makes the credit row fail after the debit was written: `500`, every balance and row as before, no audit                                                                                                                                                                                                      |
| Transfers: audit failure            | The audit sink throws: the transfer is still `201` and committed                                                                                                                                                                                                                                                                    |
| Concurrency: overspend              | Balance 1,000, 8 × 300 queued behind a held row lock: exactly 3 succeed, 5 get `Insufficient funds`, final balance 100, rows 700/400/100                                                                                                                                                                                            |
| Concurrency: daily limit            | Limit 1,000, 8 × 300 the same way: exactly 3 succeed, 5 get `Daily limit exceeded`                                                                                                                                                                                                                                                  |
| Concurrency: opposite directions    | 16 simultaneous transfers a→b and b→a: all `201` (no deadlock), totals kept, 32 rows, every `balance_after_cents` matches the running balance; all 16 refs are `TX-` + UUID and distinct                                                                                                                                            |

**The concurrency tests really test the locks:** with `FOR UPDATE` removed from the service (a temporary edit, then restored), all three fail. The other 9 transfer tests still pass. (Checked in the first round.)

**The new tests catch the old behaviour.** Each review fix was undone with a temporary edit, the transfer tests were run, and the file was restored (checked byte for byte):

| Temporary edit                                   | Result                                   |
| ------------------------------------------------ | ---------------------------------------- |
| Daily limit query without the upper bound        | Only the daily limit test fails          |
| Rows' `created_at` back to `now()`               | Only the time-after-lock-wait test fails |
| New balances turned into numbers without a check | Only the unsafe balances test fails      |
| `description: null` accepted again               | Only the validation test fails           |

**Note on a fresh database:** when all three test files start at once on an empty database, each runs `001_auth.sql`, and the parallel `CREATE EXTENSION IF NOT EXISTS pgcrypto` calls can race (`duplicate key … pg_extension_name_index`). This comes from the existing test setup and migration, not from CMP-11, and those files were not changed. Running `npm --prefix server run migrate` once first (as the Compose stack does) avoids it; the run above did that.

### Live server (isolated Docker stack, `curl`)

From the first round, before the review changes; not rerun. Only the `ref` format would now differ. Real server and seeded database, acting as Dana (`DEV_USER_ID=100245`) unless noted.

| Request                                                        | Response                                                            |
| -------------------------------------------------------------- | ------------------------------------------------------------------- |
| `GET /api/payees?userId=100317`                                | `200`, Dana's 3 payees                                              |
| Current (id 1) → savings `099-100388`, 2,500, "Savings top-up" | `201 { ref: "TX-…", balanceAfterCents: 478720 }`; savings `1242500` |
| Current → Yoav `099-100317`, 1,000, no description             | `201`, `477720`; Yoav `895000`; both rows say "Transfer"            |
| Current → `010-109001`, 11,275, "Electricity"                  | `201`, `466445`; one row                                            |
| `toAccountNumber: "100317"`                                    | `400 Invalid account number`                                        |
| `amountCents: 10.5`                                            | `400 Amount must be a positive whole number of cents`               |
| From Yoav's account (id 4)                                     | `404 Account not found`                                             |
| To the source's own number                                     | `400 Cannot transfer to the same account`                           |
| To `099-999999`                                                | `400 Account not found`                                             |
| From the credit card (balance −630.45), 1 cent                 | `400 Insufficient funds`                                            |
| From savings, 500,001 (limit 500,000)                          | `400 Daily limit exceeded`                                          |
| Body `not json`                                                | `400 Invalid JSON`                                                  |
| From savings, exactly 500,000; then 1 more cent                | `201`, then `400 Daily limit exceeded`                              |
| As Yoav: `GET /api/payees`; transfer from Dana's account       | `200 { data: [] }`; `404 Account not found`                         |
| No user (`DEV_USER_ID` empty): both endpoints                  | `401 Not logged in`; Dana's balance unchanged                       |

The database held exactly the 6 expected rows: two per internal transfer, one per external. The server log showed 4 `[audit] { actorId: 100245, event: 'transfer.created' }` lines, one per successful transfer and none for the refused ones.

### Static checks

After the review changes: root `lint` and `format:check`, server `lint` and `typecheck` all pass. Client checks are from the first round (client unchanged). Every query in the new services uses `$1`, `$2`… parameters; no SQL is built from strings. No migration or seed file changed.

## Not verified

- Real sessions: slice A's real login is not on `main`, so the user is chosen with `DEV_USER_ID`. `requireAuth` keeps its signature, so nothing here changes when it lands.
- An actual wait across UTC midnight: the database clock cannot be moved in a test. The test shows the time is read after the lock wait, and the code takes the day and `created_at` from that one value.
- Persistent audit rows: the shared `audit()` is still the console stub until CMP-23. The tests check the stub's output.

## How to reproduce

**Automated tests only (as rerun after the review):** a throwaway database with no named volume:

```bash
docker run -d --rm --name cmp11-final-test-db -p 127.0.0.1:55440:5432 \
  --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=bastion -e POSTGRES_PASSWORD=bastion \
  -e POSTGRES_DB=bastion postgres:16
export DATABASE_URL=postgres://bastion:bastion@127.0.0.1:55440/bastion
npm --prefix server run migrate   # once, see the note on a fresh database
npm --prefix server test
docker stop cmp11-final-test-db   # --rm and tmpfs: nothing is left behind
```

**Full stack with live checks (first round):**

1. Start an isolated stack on spare ports, so a running stack and its data are not touched. Copy `.env` to a scratch file with `POSTGRES_PORT=55433`, `PORT=3200`, `CLIENT_ORIGIN=http://localhost:5373`, `DEV_USER_ID=100245`, and use an override file that passes `PORT`, `CLIENT_ORIGIN` and `DEV_USER_ID` into the server's `environment` (it wins over `env_file: .env`):

   ```bash
   docker compose -p cmp11-test --env-file /tmp/cmp11.env \
     -f docker-compose.yml -f /tmp/cmp11.override.yml up -d --build --wait server
   ```

2. Automated tests, against that database:

   ```bash
   DATABASE_URL=postgres://bastion:bastion@localhost:55433/bastion npm --prefix server test
   ```

3. Live checks, for example:

   ```bash
   curl -s http://localhost:3200/api/payees
   curl -s -H 'Content-Type: application/json' \
     -d '{"fromAccountId":1,"toAccountNumber":"099-100317","amountCents":1000}' \
     http://localhost:3200/api/transfers
   docker exec cmp11-test-db-1 psql -U bastion -d bastion \
     -c "SELECT account_id, ref, amount_cents, balance_after_cents FROM transactions ORDER BY id DESC LIMIT 4"
   ```

   To act as someone else, change `DEV_USER_ID` in the scratch file and run step 1 again for `server`.

4. Remove only this stack and its own volume:

   ```bash
   docker compose -p cmp11-test down -v
   ```
