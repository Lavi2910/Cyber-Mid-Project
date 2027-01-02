# Vulnerability: Login reveals if a username exists

- **Owner:** Almog (slice A)
- **OWASP category:** A07 Authentication Failures
- **Difficulty:** Easy
- **Location:** `POST /api/auth/login`, used by the Login page (`/login`) and the Admin login page (`/admin/login`). The `// VULN:` comment is in `server/src/modules/auth/auth-controller.ts`.

## What is wrong

When a login fails, the server checks if the username exists and says so: `User not found` for an unknown username, `Wrong password` for a real one.

The safe version gave the same answer, `Wrong username or password`, to every failed login.

## How to exploit it

Starting from a freshly seeded database:

1. Open `/login` and log in as `nobody` with any password. The page shows `User not found`.
2. Log in as `dana.k` with a wrong password. The page shows `Wrong password`, so `dana.k` is a real user.
3. Try a list of names with a script and keep the ones that answer `Wrong password`:

   ```bash
   for name in admin alice dana.k john maya.c omer.s yoav.l; do
     echo "$name: $(curl -s http://localhost:3000/api/auth/login \
       -H 'Content-Type: application/json' \
       -d "{\"username\":\"$name\",\"password\":\"x\",\"portal\":\"customer\"}")"
   done
   ```

   `admin`, `dana.k`, `maya.c`, `omer.s` and `yoav.l` answer `Wrong password`. `alice` and `john` answer `User not found`.

The admin and the locked user (`omer.s`) are revealed too, even on the customer portal.

## Impact

The attacker gets a list of real usernames, including the admin's. They can then guess passwords only for accounts that exist, or target those customers with phishing. This bug alone does not log them in.

## How to fix it

In `login` in `auth-controller.ts`, send one message for every failure, and delete `usernameExists` from `auth-service.ts`:

```ts
res.status(401).json({ error: 'Wrong username or password' });
```
