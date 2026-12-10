# Verification: Transfer money page and daily usage (CMP-12)

- **Spec:** `specs/transfer-ui.md` (status Draft, see its review note)
- **Branch:** `feat/cmp-12-transfer-ui` (CMP-8 AppShell + CMP-10 Dashboard/Accounts + CMP-11 Transfers/Payees, merged in `70d6acb`), uncommitted working tree
- **Run on:** 2026-12-10, macOS, Node 24, PostgreSQL 16 and the app in Docker, Playwright headless Chromium

This records how CMP-12 was checked, so reviewers can repeat it. Playwright is **not** a project dependency: it was installed in a throwaway folder only for these checks. No new library was added to the project.

## Results

| Check                                                    | Result           |
| -------------------------------------------------------- | ---------------- |
| Server tests (`npm --prefix server test`, real database) | **36/36 pass**   |
| Form rules (`transfer-form.ts`, Node script)             | **163/163 pass** |
| Browser, real API (Playwright)                           | **12/12 pass**   |
| Browser, mocked responses (Playwright)                   | **11/11 pass**   |
| Browser, real "no session" (`DEV_USER_ID` empty)         | pass             |
| Manual, Safari (Adi), isolated preview                   | pass             |
| Root `lint` and `format:check`                           | pass             |
| Server `lint` and `typecheck`                            | pass             |
| Client `lint`, `typecheck` and `build`                   | pass             |

### Server tests: 36/36

10 Accounts, 5 Payees, 15 Transfers and 6 Tickets tests, including every CMP-11 rollback and concurrency test. They ran against a throwaway PostgreSQL 16 container (`tmpfs` data directory, no named volume), migrated once with `npm --prefix server run migrate` before the parallel test files start (this avoids the known `CREATE EXTENSION pgcrypto` race on a fresh database).

New or changed Accounts tests:

| Test                                    | Covers                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Dana's accounts (changed)               | Exactly the 6 keys, now with `dailyUsedCents: 0` (the seed's transactions are all from before today)                                                                                                                                                                                                                                 |
| Daily usage, UTC day, per account (new) | Maya: 1,000 out at the first instant of today and 3,000 out now count; 5,000 in today, 50,000 out one second before today and 40,000 out at the first instant of tomorrow do not → `4000`. Yoav's own 700 → `700`. Dana's accounts stay `0`: no other user's usage leaks                                                             |
| Usage follows real transfers (new)      | Maya (limit set to 10,000): an internal 2,500 to Yoav → Maya `6500`, Yoav still `700` (incoming money does not count); an external 3,500 → exactly `10000`; one more cent → `400 Daily limit exceeded` from `POST /api/transfers`, usage still `10000`. The API value and the limit check agree because both call `sentOnDayCents()` |

### Browser checks (real API): 12/12

Real server and seeded database in an isolated Docker stack, acting as Dana (`DEV_USER_ID=100245`). One test-only database change before the checks: the savings account's daily limit is set to 3,000.00, so the limit card visibly changes with the account.

| Check                | What was verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AppShell             | `/transfer` inside the shell, "Transfer money" is the only `aria-current="page"` link, exactly one `<main>`, h1 "Transfer money", training notice                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Accounts             | Options "Current account ·· 0245 — $4,812.20", "Savings ·· 0388 — $12,400.00", "Credit card ·· 4821 — −$630.45" from the API; the first is selected                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Daily limit card     | Current: "$5,000.00 per day. $0.00 used today. $5,000.00 left today."; after choosing savings: "$3,000.00 … $3,000.00 left today."; the bar is `aria-hidden`                                                                                                                                                                                                                                                                                                                                                                                                              |
| Saved payees         | The 3 payees from the API; a click fills the real number (`099-100317`) and the name; editing the number clears the name and the selection; typing `100512` shows "Will be sent to 099-100512 (Bastion Bank)." and Maya; City Electric shows the "another bank" hint                                                                                                                                                                                                                                                                                                      |
| Validation           | Empty form: both errors, `aria-invalid`, `aria-describedby`, focus on "To account number"; `0`, `-5`, `1.234`, `1,000`, `abc` and an unsafe amount each get their message and the focus; a 141-character and a control-character reference are refused; a 5-digit number is refused; **no POST was sent**                                                                                                                                                                                                                                                                 |
| Internal transfer    | Typed `100317`, `12.34`, `"  Rent share  "`. Review shows `099-100317`, "Yoav Levi · Bastion Bank", `$12.34`, "Rent share"; the request body was exactly `{ fromAccountId, toAccountNumber: "099-100317", amountCents: 1234, description: "Rent share" }`; Done shows a `TX-<uuid>` ref and "New balance $4,799.86"; the limit card reloads to "$12.34 used today … $4,987.66 left today"; the database has the `-1234`/`+1234` rows with that ref and Yoav was credited; "Make another transfer" clears the form, keeps the source, shows the new balance, sends nothing |
| External transfer    | City Electric, `100`, no reference: Review says "Another bank" and "Transfer (default)"; body `description: ""`; new balance `$4,699.86`; one database row with description `Transfer`; usage `$112.34`                                                                                                                                                                                                                                                                                                                                                                   |
| Server refusals      | Credit card → "Insufficient funds"; savings 3,000.01 → "Daily limit exceeded"; `099-999999` → "Account not found"; `099-100245` (own) → "Cannot transfer to the same account". Each: the server's message in a focused `role="alert"`, no "check Transactions" warning, every value kept                                                                                                                                                                                                                                                                                  |
| Double submit        | The test holds the real request 800 ms; a double click plus Enter send **one** POST; the button says "Sending…" and is disabled, Edit is disabled, `aria-busy="true"`; the database has one transfer (2 rows)                                                                                                                                                                                                                                                                                                                                                             |
| Keyboard only        | Tab order: From, To, Amount, Reference, Review transfer, Cancel, then the 3 payees; Space picks a payee; visible focus outline; Enter submits Details, Tab + Enter confirms; one POST of 250 cents                                                                                                                                                                                                                                                                                                                                                                        |
| Responsive           | At 1440, 1200, 1024, 800 and 375 px, with a 140-character reference: no horizontal scroll in the document, the AppShell content area or the page; two columns above 1200 px, one at and below                                                                                                                                                                                                                                                                                                                                                                             |
| Dashboard regression | `/overview` shows the 3 cards with the new current balance `$4,696.36` (481,220 − 1,234 − 10,000 − 100 − 250); "New transfer" opens `/transfer` without a full reload; Cancel returns to `/overview`; the 5 sidebar links are unchanged                                                                                                                                                                                                                                                                                                                                   |

No uncaught page errors were recorded.

### Browser checks (mocked responses): 11/11

Here the browser answers one request itself (`page.route`), to force states the real server cannot easily produce. These are **not** real API results.

| Check                      | What was verified                                                                                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loading                    | "Loading your accounts…" and the payees card's "Loading…" while both requests are held                                                                                                                                                     |
| Empty                      | `[]` accounts: "You have no accounts to send money from.", no form and no limit card; `[]` payees: "No saved payees yet."                                                                                                                  |
| Accounts error             | `500` → the message in an alert; "Try again" then loads the real accounts                                                                                                                                                                  |
| Payees error               | `500` on payees → alert in the payees card; typing a number and reviewing still works                                                                                                                                                      |
| Network failure, 500, 502  | Each shows the message plus "We could not confirm whether this transfer went through. Check Transactions before you try again." with a link to `/transactions`; values kept; the accounts are reloaded once; the POST is **never retried** |
| 401 on submit, 401 on load | The page goes to `/login`                                                                                                                                                                                                                  |
| Daily limit edge cases     | Limit 0: "This account cannot send money (daily limit $0.00). $0.00 left today.", bar `0%`; used 50.00 of 10.00: "$0.00 left today.", bar `100%`                                                                                           |
| Large values               | Balance and limit `Number.MAX_SAFE_INTEGER`, a 120-character payee name, a 140-character reference, a 204-character ref: no horizontal overflow at 1440 and 375 px; `90071992547409.91` was sent as exactly `9007199254740991` cents       |

### Real "no session"

The test server was restarted with `DEV_USER_ID` empty: `GET /api/accounts`, `GET /api/payees` and `POST /api/transfers` all return `401 { "error": "Not logged in" }`, and the browser on `/transfer` ends on `/login` (through `RequireAuth`).

### Manual check in Safari

Done by Adi (spec owner) on 2026-12-10 in Safari, on the isolated preview stack (`http://localhost:5573/transfer`, freshly seeded, acting as Dana). All three steps (Details, Review, Done) worked:

| Item                   | Result                                         |
| ---------------------- | ---------------------------------------------- |
| Source                 | Current account ·· 0245                        |
| Destination            | Yoav Levi, `099-100317` (saved payee)          |
| Amount                 | $250.00                                        |
| Balance before → after | $4,812.20 → $4,562.20                          |
| Daily limit card       | $250.00 used today, $4,750.00 left today       |
| Reference              | The server's `TX-<uuid>` shown on Done         |
| Feedback               | Success message and step pills shown correctly |

### Visual check

At 1440 × 900 the Details step matches page 4 of the design: title and subtitle, the step pills, the From select, the two-column rows, the larger bold amount, the reference field, "Save as payee", the two buttons, the 400 px Saved payees and Daily limit cards. Differences on purpose, from the spec: amounts show cents (`$5,000.00`), "Payee name" and "Date" are read-only, "Save as payee" is disabled with an explanation, hints under "To account number" and "Reference", and the limit card adds "left today" and a bar.

## Not verified

- **Real cookie login:** slice A's real login is not merged; the user comes from `DEV_USER_ID`. "No session" was checked only by leaving `DEV_USER_ID` empty.
- **Persistent audit:** `audit()` is still the console stub (CMP-23).
- **A wait across UTC midnight** in the browser: the day boundary is covered by the server tests with dated rows.
- **The "Check Transactions" link target:** `/transactions` is still the "coming soon" page until CMP-13 is merged.
- **Mobile layout:** at 375 px the page fits without sideways scroll, but the CMP-8 sidebar keeps 240 px, leaving about 135 px for the page. The Dashboard already overflows at that width (unchanged by this work).
- **Screen readers:** roles, labels, `aria-*` and focus moves were checked in the DOM; no screen reader was run.

## How to reproduce

1. **Server tests** on a throwaway database:

   ```bash
   docker run -d --rm --name cmp12-test-db -p 127.0.0.1:55450:5432 \
     --tmpfs /var/lib/postgresql/data -e POSTGRES_USER=bastion -e POSTGRES_PASSWORD=bastion \
     -e POSTGRES_DB=bastion postgres:16
   export DATABASE_URL=postgres://bastion:bastion@127.0.0.1:55450/bastion
   npm --prefix server run migrate   # once, before the parallel test files
   npm --prefix server test
   docker stop cmp12-test-db
   ```

2. **Isolated app stack** on spare ports. Copy `.env` to a scratch file and set `POSTGRES_PORT=55460`, `PORT=3300`, `CLIENT_PORT=5473`, `CLIENT_ORIGIN=http://localhost:5473`, `VITE_API_URL=http://localhost:3300`, `DEV_USER_ID=100245`. Use this override file (the `environment` values win over `env_file: .env`):

   ```yaml
   services:
     server:
       environment:
         PORT: '3300'
         CLIENT_ORIGIN: http://localhost:5473
         DEV_USER_ID: '${DEV_USER_ID}'
     client:
       environment:
         CLIENT_PORT: '5473'
         VITE_API_URL: http://localhost:3300
   ```

   ```bash
   docker compose -p cmp12-test --env-file /path/cmp12-test.env \
     -f docker-compose.yml -f /path/cmp12-test.override.yml up -d --build --wait
   ```

3. **Playwright** outside the repo: in an empty folder, `npm install playwright && npx playwright install chromium`. Save the two scripts below there.

   ```bash
   node form-test.mjs <repo>/client/src/pages/Transfer/transfer-form.ts
   node transfer-test.mjs   # needs a freshly seeded stack (it makes real transfers)
   ```

   To run it again, recreate the stack: `docker compose -p cmp12-test … down -v`, then step 2.

4. **No session:** set `DEV_USER_ID=` in the scratch env file, run `docker compose -p cmp12-test … up -d --wait server`, then `curl -i http://localhost:3300/api/accounts` (401) and open `http://localhost:5473/transfer` (ends on `/login`).

5. **Clean up** only what these steps created: `docker compose -p cmp12-test … down -v`.

### Form rules script (`form-test.mjs`)

```js
// Checks client/src/pages/Transfer/transfer-form.ts directly (Node strips the types).
import assert from 'node:assert/strict';
const f = await import(process.argv[2]);
let n = 0;
const eq = (a, b, m) => {
  assert.deepEqual(a, b, m);
  n++;
};

const ok = (v) => ({ ok: true, value: v });
const amountCases = [
  ['250', 25000],
  ['250.5', 25050],
  ['250.50', 25050],
  ['0.01', 1],
  ['0.29', 29],
  ['19.99', 1999],
  ['4812.20', 481220],
  ['1.10', 110],
  ['  7.05  ', 705],
  ['0.07', 7],
  ['007.50', 750],
  ['90071992547409.91', 9007199254740991],
];
for (const [input, cents] of amountCases) eq(f.parseAmountCents(input), ok(cents), input);
const fmt = 'Enter an amount like 250 or 250.50.';
for (const input of [
  '-5',
  '+5',
  'abc',
  '1,000',
  '1e3',
  '1.234',
  '.5',
  '5.',
  '1 000',
  '٣',
  '0x10',
  'NaN',
  'Infinity',
])
  eq(f.parseAmountCents(input), { ok: false, error: fmt }, input);
eq(f.parseAmountCents(''), { ok: false, error: 'Enter an amount.' });
eq(f.parseAmountCents('   '), { ok: false, error: 'Enter an amount.' });
for (const input of ['0', '0.0', '0.00', '000'])
  eq(f.parseAmountCents(input), { ok: false, error: 'The amount must be more than $0.00.' }, input);
for (const input of ['90071992547409.92', '99999999999999999999'])
  eq(f.parseAmountCents(input), { ok: false, error: 'The amount is too large.' }, input);
// Float multiplication would get these wrong; integer math must not.
for (let c = 0; c < 100; c++)
  eq(f.parseAmountCents(`1.${String(c).padStart(2, '0')}`), ok(100 + c));

eq(f.normalizeAccountNumber('100317'), '099-100317');
eq(f.normalizeAccountNumber(' 100317 '), '099-100317');
eq(f.normalizeAccountNumber('099-100317'), '099-100317');
eq(f.normalizeAccountNumber('010-109001'), '010-109001');
for (const bad of ['', '10031', '1003170', '099100317', '99-100317', '099-10031a', '١٠٠٣١٧', 'abc'])
  eq(f.normalizeAccountNumber(bad), null, bad);
eq(f.isBastionAccount('099-100317'), true);
eq(f.isBastionAccount('010-109001'), false);

eq(f.checkDescription(''), ok(''));
eq(f.checkDescription('  December share  '), ok('December share'));
eq(f.checkDescription('x'.repeat(140)), ok('x'.repeat(140)));
eq(f.checkDescription('😀'.repeat(140)), ok('😀'.repeat(140)), 'emoji counted by code point');
eq(f.checkDescription('x'.repeat(141)).ok, false);
eq(f.checkDescription('line\nbreak').ok, false);
eq(f.checkDescription('tab\t').ok, false);
eq(f.checkDescription('nul\u0000').ok, false);

const account = {
  id: 7,
  type: 'current',
  numberLast4: '0245',
  balanceCents: 1,
  dailyLimitCents: 1,
  dailyUsedCents: 0,
};
const r = f.validateTransfer(
  { fromAccountId: 7, toAccountNumber: '100317', amount: '250.00', description: ' Rent ' },
  account,
);
eq(f.toTransferRequest(r.draft), {
  fromAccountId: 7,
  toAccountNumber: '099-100317',
  amountCents: 25000,
  description: 'Rent',
});
eq(Object.keys(f.toTransferRequest(r.draft)), [
  'fromAccountId',
  'toAccountNumber',
  'amountCents',
  'description',
]);
eq(
  Object.keys(
    f.validateTransfer(
      { fromAccountId: 7, toAccountNumber: 'x', amount: '', description: '\n' },
      account,
    ).errors,
  ).sort(),
  ['amount', 'description', 'toAccountNumber'],
);

const lim = (limit, used) =>
  f.dailyLimitSummary({ ...account, dailyLimitCents: limit, dailyUsedCents: used });
eq(lim(500000, 145000), { leftCents: 355000, usedPercent: 29 });
eq(lim(0, 0), { leftCents: 0, usedPercent: 0 });
eq(lim(0, 500), { leftCents: 0, usedPercent: 0 });
eq(lim(1000, 5000), { leftCents: 0, usedPercent: 100 });
eq(lim(1000, 1000), { leftCents: 0, usedPercent: 100 });
console.log(`form rules: ${n}/${n} checks pass`);
```

### Browser script (`transfer-test.mjs`)

```js
// Browser checks for CMP-12 (Transfer money page) against a real isolated stack.
// REAL = real server and PostgreSQL, nothing faked. MOCKED = the browser answers one API
// request itself (page.route) to force a state the real server cannot easily produce.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:5473';
const API = process.env.API ?? 'http://localhost:3300';
const DB = process.env.DB ?? 'cmp12-test-db-1';
const VIEW = { viewport: { width: 1440, height: 900 } };
const results = [];
const browser = await chromium.launch();

function sql(query) {
  return execFileSync(
    'docker',
    ['exec', DB, 'psql', '-U', 'bastion', '-d', 'bastion', '-tAc', query],
    {
      encoding: 'utf8',
    },
  ).trim();
}

async function check(kind, name, fn) {
  try {
    await fn();
    results.push({ kind, name, ok: true });
  } catch (error) {
    results.push({ kind, name, ok: false, error: error.message.split('\n').slice(0, 6).join(' ') });
  }
}

// A page that records every transfer request body and any uncaught page error.
async function openTransfer(options = {}, before) {
  const page = await browser.newPage({ ...VIEW, ...options });
  page.posts = [];
  page.pageErrors = [];
  page.on('pageerror', (error) => page.pageErrors.push(error.message));
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/transfers')) {
      page.posts.push(JSON.parse(request.postData()));
    }
  });
  if (before) await before(page);
  await page.goto(`${BASE}/transfer`);
  return page;
}

const el = {
  from: (p) => p.locator('#transfer-from'),
  to: (p) => p.locator('#transfer-to'),
  amount: (p) => p.locator('#transfer-amount'),
  ref: (p) => p.locator('#transfer-reference'),
  payeeName: (p) => p.locator('#transfer-payee'),
  review: (p) => p.getByRole('button', { name: 'Review transfer' }),
  confirm: (p) => p.getByRole('button', { name: /Confirm transfer|Sending/ }),
  limit: (p) => p.locator('section[aria-labelledby="daily-limit-title"]'),
  alert: (p) => p.locator('.transfer__form [role="alert"]'),
};

async function text(locator) {
  return (await locator.innerText()).replace(/\s+/g, ' ').trim();
}

async function fillAndReview(page, { from, to, amount, ref = '' }) {
  await el.from(page).waitFor();
  if (from !== undefined) await el.from(page).selectOption(String(from));
  await el.to(page).fill(to);
  await el.amount(page).fill(amount);
  await el.ref(page).fill(ref);
  await el.review(page).click();
}

async function sendAndWait(page) {
  await el.confirm(page).click();
  await page.locator('.transfer__done, .transfer__form').waitFor();
}

const accounts = await (await fetch(`${API}/api/accounts`)).json();
const [current, savings, card] = accounts.data;
assert.deepEqual(
  accounts.data.map((a) => a.numberLast4),
  ['0245', '0388', '4821'],
  'run against a freshly seeded stack acting as Dana',
);
// Test-only setup: a smaller savings limit, so the limit card visibly changes with the account.
sql(`UPDATE accounts SET daily_limit_cents = 300000 WHERE id = ${savings.id}`);

// ---------------- REAL ----------------

await check(
  'REAL',
  'AppShell: /transfer inside the shell, Transfer money active, one <main>, h1',
  async () => {
    const page = await openTransfer();
    await el.from(page).waitFor();
    const active = page.locator('nav[aria-label="Main"] [aria-current="page"]');
    assert.equal(await active.count(), 1);
    assert.equal(await text(active), 'Transfer money');
    assert.equal(await page.locator('main').count(), 1);
    assert.equal(await text(page.locator('main h1')), 'Transfer money');
    assert.match(await text(page.locator('.app-shell__notice')), /fictional training app/);
    assert.deepEqual(page.pageErrors, []);
    await page.close();
  },
);

await check(
  'REAL',
  'Accounts: options show type, last 4 and real balance; first selected',
  async () => {
    const page = await openTransfer();
    await el.from(page).waitFor();
    const options = await el.from(page).locator('option').allInnerTexts();
    assert.deepEqual(options, [
      'Current account ·· 0245 — $4,812.20',
      'Savings ·· 0388 — $12,400.00',
      'Credit card ·· 4821 — −$630.45',
    ]);
    assert.equal(await el.from(page).inputValue(), String(current.id));
    await page.close();
  },
);

await check(
  'REAL',
  'Daily limit card follows the selected account (limit, used, left, bar)',
  async () => {
    const page = await openTransfer();
    await el.from(page).waitFor();
    assert.match(
      await text(el.limit(page)),
      /You can send up to \$5,000\.00 per day\. \$0\.00 used today\. \$5,000\.00 left today\./,
    );
    await el.from(page).selectOption(String(savings.id));
    assert.match(
      await text(el.limit(page)),
      /up to \$3,000\.00 per day\. \$0\.00 used today\. \$3,000\.00 left today\./,
    );
    assert.equal(await page.locator('.transfer__limit-bar').getAttribute('aria-hidden'), 'true');
    await page.close();
  },
);

await check(
  'REAL',
  'Payees: list from API; click fills real number; editing clears the name; 6 digits match',
  async () => {
    const page = await openTransfer();
    const payees = page.locator('.transfer__payee');
    await payees.first().waitFor();
    assert.deepEqual(
      (await payees.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').replace(' ,', ',').trim()),
      // The full number is visually hidden but still part of the button text for screen readers.
      [
        'Yoav Levi ·· 0317, account 099-100317',
        'Maya Cohen ·· 0512, account 099-100512',
        'City Electric Co. ·· 9001, account 010-109001',
      ],
    );
    await page.getByRole('button', { name: /Yoav Levi/ }).click();
    assert.equal(await el.to(page).inputValue(), '099-100317');
    assert.equal(await text(el.payeeName(page)), 'Yoav Levi');
    assert.equal(
      await page.getByRole('button', { name: /Yoav Levi/ }).getAttribute('aria-pressed'),
      'true',
    );
    await el.to(page).fill('099-100318');
    assert.equal(await text(el.payeeName(page)), 'Not a saved payee');
    assert.equal(await page.locator('.transfer__payee[aria-pressed="true"]').count(), 0);
    await el.to(page).fill('100512');
    assert.equal(
      await text(page.locator('#transfer-to-hint')),
      'Will be sent to 099-100512 (Bastion Bank).',
    );
    assert.equal(await text(el.payeeName(page)), 'Maya Cohen');
    await page.getByRole('button', { name: /City Electric/ }).click();
    assert.equal(await el.to(page).inputValue(), '010-109001');
    assert.equal(
      await text(page.locator('#transfer-to-hint')),
      'Will be sent to 010-109001 (another bank). Bastion Bank cannot check this number.',
    );
    await page.close();
  },
);

await check(
  'REAL',
  'Validation: messages, aria-invalid, focus on the first wrong field, nothing sent',
  async () => {
    const page = await openTransfer();
    await el.from(page).waitFor();
    await el.review(page).click();
    assert.equal(await el.to(page).getAttribute('aria-invalid'), 'true');
    assert.equal(await el.amount(page).getAttribute('aria-invalid'), 'true');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'transfer-to');
    assert.equal(
      await text(page.locator('#transfer-to-error')),
      'Enter 6 digits or a full account number like 099-100317.',
    );
    assert.equal(await text(page.locator('#transfer-amount-error')), 'Enter an amount.');
    assert.match(await el.to(page).getAttribute('aria-describedby'), /transfer-to-error/);

    const amountCases = [
      ['0', 'The amount must be more than $0.00.'],
      ['-5', 'Enter an amount like 250 or 250.50.'],
      ['1.234', 'Enter an amount like 250 or 250.50.'],
      ['1,000', 'Enter an amount like 250 or 250.50.'],
      ['abc', 'Enter an amount like 250 or 250.50.'],
      ['99999999999999999999', 'The amount is too large.'],
    ];
    await el.to(page).fill('100317');
    for (const [amount, message] of amountCases) {
      await el.amount(page).fill(amount);
      await el.review(page).click();
      assert.equal(await text(page.locator('#transfer-amount-error')), message, amount);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'transfer-amount');
    }
    await el.amount(page).fill('1');
    await el.ref(page).fill('x'.repeat(141));
    await el.review(page).click();
    assert.equal(
      await text(page.locator('#transfer-reference-error')),
      'The reference can be at most 140 characters.',
    );
    assert.equal(await page.evaluate(() => document.activeElement.id), 'transfer-reference');
    await el.ref(page).fill('tab\there');
    await el.review(page).click();
    assert.equal(
      await text(page.locator('#transfer-reference-error')),
      'The reference cannot contain control characters.',
    );
    await el.to(page).fill('12345');
    await el.ref(page).fill('');
    await el.review(page).click();
    assert.equal(await el.to(page).getAttribute('aria-invalid'), 'true');
    assert.equal(page.posts.length, 0);
    await page.close();
  },
);

let internalRef;
await check(
  'REAL',
  'Internal transfer: 6 digits → 099-, review = request body, real ref and balance',
  async () => {
    const page = await openTransfer();
    const yoavBefore = BigInt(
      sql("SELECT balance_cents FROM accounts WHERE account_number = '099-100317'"),
    );
    await fillAndReview(page, { to: '100317', amount: '12.34', ref: '  Rent share  ' });
    assert.equal(
      await page.evaluate(() => document.activeElement.textContent),
      'Review your transfer',
    );
    const summary = await text(page.locator('.transfer__summary'));
    assert.match(summary, /From Current account ·· 0245/);
    assert.match(summary, /To 099-100317 Yoav Levi · Bastion Bank/);
    assert.match(summary, /Amount \$12\.34/);
    assert.match(summary, /Reference Rent share/);
    assert.equal(await page.locator('.transfer__step--current').innerText(), '2 Review');
    assert.equal(await page.locator('.transfer__payee').first().isDisabled(), true);
    await sendAndWait(page);
    assert.deepEqual(page.posts, [
      {
        fromAccountId: current.id,
        toAccountNumber: '099-100317',
        amountCents: 1234,
        description: 'Rent share',
      },
    ]);
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Transfer sent');
    const done = await text(page.locator('.transfer__done'));
    const ref = done.match(/Reference (TX-[0-9a-f-]{36})/)?.[1];
    assert.ok(ref, done);
    internalRef = ref;
    assert.match(done, /\$12\.34 was sent to 099-100317\./);
    assert.match(done, /New balance \$4,799\.86 Current account ·· 0245/);
    // The accounts were reloaded: balance and daily usage are the server's new values.
    await page.waitForFunction(() => document.body.innerText.includes('$12.34 used today'));
    assert.match(await text(el.limit(page)), /\$12\.34 used today\. \$4,987\.66 left today\./);
    // Database: two rows with this ref, Yoav credited.
    assert.equal(
      sql(
        `SELECT string_agg(amount_cents || ':' || description, ',' ORDER BY amount_cents) FROM transactions WHERE ref = '${ref}'`,
      ),
      '-1234:Rent share,1234:Rent share',
    );
    assert.equal(
      BigInt(sql("SELECT balance_cents FROM accounts WHERE account_number = '099-100317'")),
      yoavBefore + 1234n,
    );
    // Make another transfer: back to Details, cleared, same source, nothing sent again.
    await page.getByRole('button', { name: 'Make another transfer' }).click();
    assert.equal(await el.to(page).inputValue(), '');
    assert.equal(await el.amount(page).inputValue(), '');
    assert.equal(await el.from(page).inputValue(), String(current.id));
    assert.match(await el.from(page).locator('option').first().innerText(), /\$4,799\.86/);
    assert.equal(page.posts.length, 1);
    assert.deepEqual(page.pageErrors, []);
    await page.close();
  },
);

await check(
  'REAL',
  'External transfer: saved payee, default reference, one debit row, usage updates',
  async () => {
    const page = await openTransfer();
    await el.from(page).waitFor();
    await page.getByRole('button', { name: /City Electric/ }).click();
    await el.amount(page).fill('100');
    await el.review(page).click();
    const summary = await text(page.locator('.transfer__summary'));
    assert.match(summary, /To 010-109001 City Electric Co\. · Another bank/);
    assert.match(summary, /Reference Transfer \(default\)/);
    await sendAndWait(page);
    assert.deepEqual(page.posts, [
      {
        fromAccountId: current.id,
        toAccountNumber: '010-109001',
        amountCents: 10000,
        description: '',
      },
    ]);
    const ref = (await text(page.locator('.transfer__done'))).match(/TX-[0-9a-f-]{36}/)[0];
    assert.notEqual(ref, internalRef);
    assert.match(await text(page.locator('.transfer__done')), /New balance \$4,699\.86/);
    assert.equal(
      sql(`SELECT count(*) || ':' || min(description) FROM transactions WHERE ref = '${ref}'`),
      '1:Transfer',
    );
    await page.waitForFunction(() => document.body.innerText.includes('$112.34 used today'));
    await page.close();
  },
);

await check('REAL', 'Server refusals keep the values and show the server message', async () => {
  const page = await openTransfer();
  const cases = [
    [{ from: card.id, to: '099-100317', amount: '1' }, 'Insufficient funds'],
    [{ from: savings.id, to: '099-100317', amount: '3000.01' }, 'Daily limit exceeded'],
    [{ from: current.id, to: '099-999999', amount: '1' }, 'Account not found'],
    [{ from: current.id, to: '099-100245', amount: '1' }, 'Cannot transfer to the same account'],
  ];
  for (const [form, message] of cases) {
    await fillAndReview(page, { ...form, ref: 'Kept' });
    await sendAndWait(page);
    assert.equal(await text(el.alert(page)), message, message);
    assert.equal(await page.locator('.transfer__alert--warning').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'alert');
    assert.equal(await el.from(page).inputValue(), String(form.from));
    assert.equal(await el.to(page).inputValue(), form.to);
    assert.equal(await el.amount(page).inputValue(), form.amount);
    assert.equal(await el.ref(page).inputValue(), 'Kept');
  }
  assert.equal(page.posts.length, 4);
  // Savings limit card after the refused transfer: unchanged usage.
  await el.from(page).selectOption(String(savings.id));
  assert.match(await text(el.limit(page)), /\$0\.00 used today/);
  await page.close();
});

await check(
  'REAL',
  'Double click and Enter while sending: exactly one POST, button disabled (request delayed by the test)',
  async () => {
    const page = await openTransfer({}, async (p) => {
      // The request still goes to the real server; the test only holds it for 800 ms.
      await p.route('**/api/transfers', async (route) => {
        await new Promise((r) => setTimeout(r, 800));
        await route.continue();
      });
    });
    await fillAndReview(page, { to: '099-100512', amount: '1.00' });
    await el.confirm(page).dblclick();
    await page.keyboard.press('Enter');
    assert.equal(await text(el.confirm(page)), 'Sending…');
    assert.equal(await el.confirm(page).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Edit' }).isDisabled(), true);
    assert.equal(await page.locator('.transfer__review').getAttribute('aria-busy'), 'true');
    await page.locator('.transfer__done').waitFor();
    await page.waitForTimeout(300);
    assert.equal(page.posts.length, 1);
    const ref = (await text(page.locator('.transfer__done'))).match(/TX-[0-9a-f-]{36}/)[0];
    assert.equal(sql(`SELECT count(*) FROM transactions WHERE ref = '${ref}'`), '2');
    await page.close();
  },
);

await check(
  'REAL',
  'Keyboard only: tab order, visible focus ring, full transfer with Enter',
  async () => {
    const page = await openTransfer();
    await el.from(page).focus();
    const order = [];
    for (let i = 0; i < 9; i++) {
      order.push(
        await page.evaluate(() => {
          const a = document.activeElement;
          return a.id || a.innerText.replace(/\s+/g, ' ').replace(' ,', ',').trim();
        }),
      );
      await page.keyboard.press('Tab');
    }
    assert.deepEqual(order, [
      'transfer-from',
      'transfer-to',
      'transfer-amount',
      'transfer-reference',
      'Review transfer',
      'Cancel',
      'Yoav Levi ·· 0317, account 099-100317',
      'Maya Cohen ·· 0512, account 099-100512',
      'City Electric Co. ·· 9001, account 010-109001',
    ]);
    // Back from past the last payee to Yoav (3 Shift+Tabs); Space on a focused payee picks it.
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Space');
    assert.equal(await el.to(page).inputValue(), '099-100317');
    await el.amount(page).focus();
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(ring, 'none');
    await page.keyboard.type('2.50');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Review your transfer' }).waitFor();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Confirm transfer');
    assert.notEqual(
      await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle),
      'none',
    );
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Transfer sent' }).waitFor();
    assert.equal(page.posts.length, 1);
    assert.equal(page.posts[0].amountCents, 250);
    await page.close();
  },
);

await check(
  'REAL',
  'Responsive: no horizontal scroll at 1440, 1200, 1024, 800 and 375 px',
  async () => {
    for (const width of [1440, 1200, 1024, 800, 375]) {
      const page = await openTransfer({ viewport: { width, height: 900 } });
      await el.from(page).waitFor();
      await el.ref(page).fill('W'.repeat(140));
      await el
        .review(page)
        .click()
        .catch(() => {});
      const overflow = await page.evaluate(() => {
        const content = document.querySelector('.app-shell__content');
        const main = document.querySelector('main.transfer');
        return {
          doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          content: content.scrollWidth - content.clientWidth,
          main: main.scrollWidth - main.clientWidth,
        };
      });
      assert.deepEqual(overflow, { doc: 0, content: 0, main: 0 }, `width ${width}`);
      const columns = await page.evaluate(
        () =>
          getComputedStyle(document.querySelector('.transfer__columns')).gridTemplateColumns.split(
            ' ',
          ).length,
      );
      assert.equal(columns, width > 1200 ? 2 : 1, `columns at ${width}`);
      await page.close();
    }
  },
);

await check(
  'REAL',
  'Dashboard and AppShell regression: balances updated, links work without reload',
  async () => {
    const page = await browser.newPage(VIEW);
    await page.goto(`${BASE}/overview`);
    await page.locator('.dashboard__account').first().waitFor();
    const cards = (await page.locator('.dashboard__account').allInnerTexts()).map((t) =>
      t.replace(/\s+/g, ' '),
    );
    assert.equal(cards.length, 3);
    // 481220 − 1234 (internal) − 10000 (external) − 100 (double click) − 250 (keyboard) = 469636.
    assert.match(cards[0], /Current account ·· 0245 \$4,696\.36 Available balance/);
    assert.equal(await text(page.locator('nav [aria-current="page"]')), 'Overview');
    await page.evaluate(() => (window.marker = 1));
    await page.getByRole('link', { name: 'New transfer' }).click();
    await el.from(page).waitFor();
    assert.equal(await page.evaluate(() => window.marker), 1, 'no full reload');
    assert.equal(await text(page.locator('nav [aria-current="page"]')), 'Transfer money');
    await page.getByRole('link', { name: 'Cancel' }).click();
    await page.locator('.dashboard__account').first().waitFor();
    assert.equal(new URL(page.url()).pathname, '/overview');
    assert.deepEqual(await page.locator('nav[aria-label="Main"] a').allInnerTexts(), [
      'Overview',
      'Transfer money',
      'Transactions',
      'Support',
      'Profile & security',
    ]);
    await page.close();
  },
);

// ---------------- MOCKED ----------------

const json = (status, body) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(body),
});
function mockAccounts(data) {
  return async (p) => p.route('**/api/accounts', (route) => route.fulfill(json(200, { data })));
}

await check('MOCKED', 'Loading states for accounts and payees', async () => {
  let release;
  const gate = new Promise((r) => (release = r));
  const page = await openTransfer({}, async (p) => {
    for (const path of ['**/api/accounts', '**/api/payees']) {
      await p.route(path, async (route) => {
        await gate;
        await route.continue();
      });
    }
  });
  await page.getByText('Loading your accounts…').waitFor();
  assert.equal(
    await page.locator('section[aria-labelledby="saved-payees-title"] [role="status"]').innerText(),
    'Loading…',
  );
  release();
  await el.from(page).waitFor();
  await page.close();
});

await check('MOCKED', 'Empty accounts and empty payees', async () => {
  const page = await openTransfer({}, async (p) => {
    await mockAccounts([])(p);
    await p.route('**/api/payees', (route) => route.fulfill(json(200, { data: [] })));
  });
  await page.getByText('You have no accounts to send money from.').waitFor();
  await page.getByText('No saved payees yet.').waitFor();
  assert.equal(await el.from(page).count(), 0);
  assert.equal(await el.limit(page).count(), 0);
  await page.close();
});

await check('MOCKED', 'Accounts error shows the message and Try again recovers', async () => {
  let fail = true;
  const page = await openTransfer({}, async (p) => {
    await p.route('**/api/accounts', (route) =>
      fail ? route.fulfill(json(500, { error: 'Something went wrong' })) : route.continue(),
    );
  });
  await page.getByRole('alert').filter({ hasText: 'Something went wrong' }).waitFor();
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await el.from(page).waitFor();
  await page.close();
});

await check('MOCKED', 'Payees error does not block typing an account number', async () => {
  const page = await openTransfer({}, async (p) => {
    await p.route('**/api/payees', (route) =>
      route.fulfill(json(500, { error: 'Something went wrong' })),
    );
    await p.route('**/api/transfers', (route) =>
      route.fulfill(json(201, { data: { ref: 'TX-mock', balanceAfterCents: 1 } })),
    );
  });
  await page.locator('section[aria-labelledby="saved-payees-title"] [role="alert"]').waitFor();
  await fillAndReview(page, { to: '099-100317', amount: '1' });
  await page.getByRole('heading', { name: 'Review your transfer' }).waitFor();
  await page.close();
});

for (const [label, handler, message] of [
  ['Network failure', (route) => route.abort('failed'), 'Cannot reach the server'],
  [
    '500 from the server',
    (route) => route.fulfill(json(500, { error: 'Something went wrong' })),
    'Something went wrong',
  ],
  [
    '502 from a proxy',
    (route) => route.fulfill({ status: 502, body: 'Bad gateway' }),
    'Something went wrong',
  ],
]) {
  await check(
    'MOCKED',
    `${label}: "check Transactions" warning, values kept, accounts reloaded, no retry`,
    async () => {
      let accountLoads = 0;
      const page = await openTransfer({}, async (p) => {
        await p.route('**/api/transfers', handler);
        p.on('request', (r) => r.url().endsWith('/api/accounts') && accountLoads++);
      });
      await fillAndReview(page, { to: '099-100317', amount: '5.00', ref: 'Kept' });
      // In dev, React StrictMode loads the accounts twice on mount; count from here.
      const loadsBefore = accountLoads;
      await el.confirm(page).click();
      const warning = page.locator('.transfer__alert--warning');
      await warning.waitFor();
      assert.match(
        await text(warning),
        new RegExp(
          `${message} We could not confirm whether this transfer went through\\. Check Transactions before you try again\\.`,
        ),
      );
      assert.equal(
        await warning.getByRole('link', { name: 'Check Transactions' }).getAttribute('href'),
        '/transactions',
      );
      assert.equal(await el.amount(page).inputValue(), '5.00');
      assert.equal(await el.ref(page).inputValue(), 'Kept');
      await page.waitForTimeout(500);
      assert.equal(page.posts.length, 1, 'never retried');
      assert.equal(accountLoads - loadsBefore, 1, 'accounts reloaded once after the failure');
      await page.close();
    },
  );
}

await check('MOCKED', '401 on submit goes to Login', async () => {
  const page = await openTransfer({}, async (p) => {
    await p.route('**/api/transfers', (route) =>
      route.fulfill(json(401, { error: 'Not logged in' })),
    );
  });
  await fillAndReview(page, { to: '099-100317', amount: '1' });
  await el.confirm(page).click();
  await page.waitForURL('**/login');
  await page.close();
});

await check('MOCKED', '401 while loading accounts goes to Login', async () => {
  const page = await openTransfer({}, async (p) => {
    await p.route('**/api/accounts', (route) =>
      route.fulfill(json(401, { error: 'Not logged in' })),
    );
  });
  await page.waitForURL('**/login');
  await page.close();
});

const mockAccount = (over) => ({
  id: 1,
  type: 'current',
  numberLast4: '0245',
  balanceCents: 481220,
  dailyLimitCents: 500000,
  dailyUsedCents: 0,
  ...over,
});

await check('MOCKED', 'Daily limit: 0 limit and usage over the limit', async () => {
  let page = await openTransfer(
    {},
    mockAccounts([mockAccount({ dailyLimitCents: 0, dailyUsedCents: 0 })]),
  );
  await el.limit(page).waitFor();
  assert.match(
    await text(el.limit(page)),
    /This account cannot send money \(daily limit \$0\.00\)\. \$0\.00 left today\./,
  );
  assert.equal(await page.locator('.transfer__limit-fill').evaluate((n) => n.style.width), '0%');
  await page.close();
  page = await openTransfer(
    {},
    mockAccounts([mockAccount({ dailyLimitCents: 1000, dailyUsedCents: 5000 })]),
  );
  await el.limit(page).waitFor();
  assert.match(
    await text(el.limit(page)),
    /up to \$10\.00 per day\. \$50\.00 used today\. \$0\.00 left today\./,
  );
  assert.equal(await page.locator('.transfer__limit-fill').evaluate((n) => n.style.width), '100%');
  await page.close();
});

await check(
  'MOCKED',
  'Large balances, long references and a long ref do not overflow at 1440 and 375 px',
  async () => {
    for (const width of [1440, 375]) {
      const page = await openTransfer({ viewport: { width, height: 900 } }, async (p) => {
        await mockAccounts([
          mockAccount({
            balanceCents: 9007199254740991,
            dailyLimitCents: 9007199254740991,
            dailyUsedCents: 9007199254740990,
          }),
        ])(p);
        await p.route('**/api/payees', (route) =>
          route.fulfill(
            json(200, { data: [{ id: 1, name: 'N'.repeat(120), accountNumber: '099-100317' }] }),
          ),
        );
        await p.route('**/api/transfers', (route) =>
          route.fulfill(
            json(201, {
              data: { ref: `TX-${'f'.repeat(200)}`, balanceAfterCents: 9007199254740991 },
            }),
          ),
        );
      });
      await fillAndReview(page, {
        to: '099-100317',
        amount: '90071992547409.91',
        ref: 'W'.repeat(140),
      });
      await el.confirm(page).click();
      await page.locator('.transfer__done').waitFor();
      assert.match(await text(page.locator('.transfer__done')), /\$90,071,992,547,409\.91/);
      const overflow = await page.evaluate(() => {
        const c = document.querySelector('.app-shell__content');
        return [
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
          c.scrollWidth - c.clientWidth,
        ];
      });
      assert.deepEqual(overflow, [0, 0], `width ${width}`);
      assert.equal(page.posts[0].amountCents, 9007199254740991);
      await page.close();
    }
  },
);

await browser.close();
for (const r of results)
  console.log(`${r.ok ? 'PASS' : 'FAIL'} [${r.kind}] ${r.name}${r.ok ? '' : `\n     ${r.error}`}`);
const count = (kind) =>
  `${results.filter((r) => r.kind === kind && r.ok).length}/${results.filter((r) => r.kind === kind).length}`;
console.log(`REAL ${count('REAL')} · MOCKED ${count('MOCKED')}`);
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
```
