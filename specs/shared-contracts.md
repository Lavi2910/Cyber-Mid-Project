# Spec: Shared stubs and conventions (Day 0 contract)

- **Owner:** Almog (A) for auth, Noam (D) for audit, whole team agrees
- **Status:** Draft

## Goal

The few pieces of shared code everyone calls from day one. On Day 0 they are stubs, so B, C and D can work before real login and the audit table exist. Later the owner swaps the inside, and **the signature never changes**.

## `requireAuth` (owner A)

```ts
// server/src/lib/auth.ts
export type AuthUser = {
  id: number;
  username: string;
  displayName: string;
  role: 'customer' | 'admin';
};

// Express middleware. On success sets req.user and calls next().
export function requireAuth(req, res, next): void;
```

- **Day 0 stub:** if `DEV_USER_ID` is set, load that user from `users` and set `req.user`. If it is not set, return `401`.
- **Real version:** read the `sid` cookie, find a session that has not expired, load its user. Otherwise `401 { error: "Not logged in" }`.
- Real login wins when there is a valid cookie; `DEV_USER_ID` is only a fallback, and must be empty in production.

## `requireAdmin` (owner A)

```ts
export function requireAdmin(req, res, next): void;
```

Runs after `requireAuth`. `403 { error: "Admins only" }` unless `req.user.role === 'admin'`. Same code on Day 0 and later.

## `audit` (owner D)

```ts
// server/src/lib/audit.ts
export async function audit(actorId: number | null, event: string): Promise<void>;
```

- **Day 0 stub:** `console.log` the event.
- **Real version:** insert a row into `audit_log`.
- Never throws: an audit failure must not break the request.
- Event names follow the design's audit log: `<thing>.<what happened>`. The list: `login.succeeded`, `login.failed`, `logout`, `transfer.created`, `user.updated`, `password.changed`, `ticket.created`, `ticket.replied`.

## Responses and errors

- Success: `res.json({ data })`. No body: `res.status(204).end()`.
- Error: `res.status(code).json({ error: "Short message" })`.
- Codes: `400` bad input, `401` not logged in, `403` not allowed, `404` not found (also for other users' data), `413` request body over the configured limit, `500` anything unexpected.
- The shared error handler in `server/src/app.ts` returns JSON for known request errors. It logs unexpected errors and returns `500 { error: "Something went wrong" }`. No stack traces to the client.
- The client helper `client/src/lib/api.ts` returns `data`, or throws an `Error` with the `error` message.

## Folder layout (from the split doc)

- **client/src/pages/{Page}/**: one folder per page (Home, Login, Dashboard, Transfer, Transactions, Profile, Support, Admin)
- **client/src/components/**: shared components, including AppShell (B)
- **client/src/lib/api.ts**: API helper
- **server/src/modules/{module}/**: routes + queries per module (auth, help, accounts, transfers, ...)
- **server/src/lib/**: db.ts, auth.ts, audit.ts, errors
- **db/migrations/, db/seeds/**: see specs/db-schema.md

Each student only touches their own page and module folders.

## Environment variables

Listed in `.env.example`, real values in `.env` (never committed).

| Name               | Example                                    | Used by                                          |
| ------------------ | ------------------------------------------ | ------------------------------------------------ |
| DATABASE_URL       | postgres://bastion:bastion@db:5432/bastion | server                                           |
| PORT               | 3000                                       | server                                           |
| CLIENT_ORIGIN      | http://localhost:5173                      | server (CORS, cookies)                           |
| DEV_USER_ID        | 100245                                     | `requireAuth` stub; empty = real login only      |
| SESSION_TTL_HOURS  | 12                                         | auth                                             |
| REMEMBER_ME_DAYS   | 30                                         | auth                                             |
| SEED_USER_PASSWORD | (any dev password)                         | seed: every seed user gets this password, hashed |
| VITE_API_URL       | http://localhost:3000                      | client                                           |

## Seed users

From the design. All 5 users share one password, `SEED_USER_PASSWORD` from `.env` (decided), stored hashed.

| id     | username | role     | Used for                                                                        |
| ------ | -------- | -------- | ------------------------------------------------------------------------------- |
| 100001 | admin    | admin    | Site Administrator, admin screens (`DEV_USER_ID=100001`)                        |
| 100245 | dana.k   | customer | Dana Katz, main customer, owns accounts 0245, 0388, 4821 (`DEV_USER_ID=100245`) |
| 100317 | yoav.l   | customer | Yoav Levi                                                                       |
| 100512 | maya.c   | customer | Maya Cohen                                                                      |
| 100688 | omer.s   | customer | Omer Shapiro, status `locked`, has ticket #4421                                 |

## Day 0 deliverables

- A: skeleton that runs with `docker compose up` (client, server, postgres), migration and seed runner, `requireAuth`/`requireAdmin` stubs, the client API helper `client/src/lib/api.ts`, error handler, `.env.example`.
- B: empty `AppShell` (sidebar and colors) that every screen sits inside.
- D: `audit()` stub.
- Everyone: their migration and seed files, matching `specs/db-schema.md`.

## Acceptance criteria

- [ ] With `DEV_USER_ID=100245`, every `user` route acts as Dana without logging in.
- [ ] With `DEV_USER_ID=100001`, admin routes work; with 100245 they return `403`.
- [ ] Calling `audit()` never breaks a request, even if the DB insert fails.
- [ ] Every error response has the `{ error }` shape.

## Open questions

None. All answered.
