# Vulnerability: Read another customer's account by its id

- **Owner:** Adi (slice B)
- **OWASP category:** API1 Broken Object Level Authorization
- **Difficulty:** Easy
- **Location:** `GET /api/accounts/:id`. No page calls it. The `// VULN:` comment is in `server/src/modules/accounts/accounts-controller.ts`.
- **Jira:** CMP-40

## What is wrong

The endpoint checks that someone is logged in, but not that the account belongs to them. It takes the id from the URL and returns that account to any logged-in user.

The safe version passes the signed-in user's id to the query too, and answers `404 Account not found` for someone else's account. `GET /api/accounts` (the list) is still safe.

## How to exploit it

Starting from a freshly seeded database:

1. Open `/login` and log in as `dana.k` with the seed password.
2. In the same browser, open `http://localhost:3000/api/accounts`. Dana's own accounts have ids `1`, `2` and `3`. The ids are sequential, so the next ones are easy to guess.
3. Open `http://localhost:3000/api/accounts/4`. The answer is Yoav's account, not Dana's:

   ```json
   {
     "data": {
       "id": 4,
       "type": "current",
       "numberLast4": "0317",
       "balanceCents": 894000,
       "dailyLimitCents": 500000,
       "dailyUsedCents": 0
     }
   }
   ```

4. Keep changing the number: `5` and `6` are two more customers.

## Impact

Any customer can go through the ids and read every account in the bank: type, last 4 digits, balance, daily limit and how much was sent today. They cannot change anything or move money with this bug.

## How to fix it

In `detail` in `accounts-controller.ts`, pass the signed-in user's id:

```ts
const account = await accountsService.findAccount(id, authenticatedUser(req).id);
```

In `findAccount` in `accounts-service.ts`, accept it as `userId` and add it to the query:

```sql
WHERE id = $1 AND user_id = $2 AND type <> 'redeemed_savings'
```
