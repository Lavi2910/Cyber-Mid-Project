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

| type | use for |
|------|---------|
| feat | new feature / page / endpoint |
| fix | bug fix |
| vuln | planting an intentional vulnerability |
| test | tests only |
| docs | docs / report |
| chore | config, deps, CI |
| refactor | no behaviour change |

CI fails the PR if the branch name doesn't match.

## No AI attribution
Commits and PR descriptions must not credit an AI tool (no `Co-Authored-By: Claude`, no "Generated with Claude Code", no commits authored as Claude). The `no-ai-attribution` check enforces this. If you use Claude Code locally, set `"includeCoAuthoredBy": false` in your Claude settings and make sure `git config user.name/user.email` are yours.

## Required npm scripts
Both `client/` and `server/` must define `lint` and `build` (server `build` optional). `test` and `migrate` are run if present.
