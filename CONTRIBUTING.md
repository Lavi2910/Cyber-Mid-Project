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
Commits, commit authors and PR descriptions must not credit an AI tool: Claude, Codex/ChatGPT/OpenAI, Copilot, Cursor, Gemini, Aider, Devin, Windsurf and the like. That means no `Co-Authored-By: <tool>` trailers, no "Generated with/by <tool>" lines, and no commits authored or committed by a tool's bot account. The `no-ai-attribution` check enforces this.

Turn it off at the source:
- **Claude Code**: `"includeCoAuthoredBy": false` in `~/.claude/settings.json`.
- **Codex / Copilot agent / other cloud agents**: don't let them open PRs or push to this repo; copy the change into your own branch and commit it yourself.
- **Aider**: `--no-attribute-author --no-attribute-committer --no-attribute-co-authored-by`.
- Always check `git config user.name` / `user.email` are yours.

## Required npm scripts
Both `client/` and `server/` must define `lint` and `build` (server `build` optional). `test` and `migrate` are run if present.
