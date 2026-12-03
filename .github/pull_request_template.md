## What
<!-- מה ה-PR עושה, במשפט-שניים -->

## Slice / area
- [ ] A – Platform + Auth + Public
- [ ] B – Accounts + Transfers
- [ ] C – Transactions + Profile
- [ ] D – Support + Admin

## How to test
<!-- צעדים לבדיקה מקומית: endpoint, עמוד, משתמש מה-seed -->

## Checklist
- [ ] CI ירוק (lint, build, test)
- [ ] אין שינוי בחוזים המשותפים (schema, endpoints, requireAuth) בלי לעדכן את כולם
- [ ] Migration חדש? רץ נקי מ-DB ריק
- [ ] חולשה מכוונת? מסומנת בהערה `// VULN:` עם קישור ל-OWASP
