# Contributing

## Flow

1. `git switch main && git pull`
2. `git switch -c feat/<short-name>`
3. Commit, push, open a PR to `main`.
4. CI must be green and 1 teammate must approve. Then **Squash and merge**.
5. Delete the branch (GitHub does it automatically).

Direct pushes to `main` are blocked.

## Branch names

`<type>/<short-name>` in lowercase, e.g. `feat/login-page`, `fix/transfer-rounding`.

| type     | use for                               |
| -------- | ------------------------------------- |
| feat     | new feature / page / endpoint         |
| fix      | bug fix                               |
| vuln     | planting an intentional vulnerability |
| test     | tests only                            |
| chore    | config, deps, CI                      |
| refactor | no behaviour change                   |

CI fails the PR if the branch name doesn't match.

## Lint and formatting

ESLint (code mistakes) and Prettier (code style) are set up at the repo root. Before you push:

```bash
npm install        # once
npm run lint       # find problems (lint:fix fixes what it can)
npm run format     # reformat every file
```

CI runs `npm run lint` and `npm run format:check` on every PR.

## Required npm scripts

Both `client/` and `server/` must define `lint`, `typecheck` (`tsc --noEmit`) and `build` (server `build` optional). `test` and `migrate` are run if present.
