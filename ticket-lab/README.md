# ticket-lab

Helper agents for taking a ticket to a small, shippable PR, plus the tests that prove each one works.

- `agents/`: the helper agents (a Claude Code plugin). Today: `intent-validator`.
- `labs/<name>/`: one lab per subject. Hypothesis, eval cases, dated results. Run with `bin/lab <name>`; exits non-zero below threshold (checked 2026-12-07 with a deliberately failing case).
- `skills/ticket`, `skills/submit`: the `/ticket` and `/submit` skills (symlinked into `claude/.claude/skills`). `bin/submit-tools` backs `/submit` (last Jira key, safe branch rename, PR base). `bin/ready` computes the ready set for it; `bin/new-worktree` creates worktrees (used by the Herdr worktree-creator mod and by fan-out).
- `bin/board`: read-only view of everything in flight across `~/work`, `~/play` and `~/spike` (override with `--roots` or `BOARD_ROOTS`). Rows group by Jira key (branch prefix, else PR-title prefix); `ticket-NN` is the unit. Computed live from git, `gh` and worktrees; `--no-pr` for offline. Tests: `python3 -I -m unittest discover -s board`.
- `bin/cleanup`: removes worktrees and local branches whose PR merged. Dry run by default; `--apply` to act; `--remote` also deletes the remote branch. Refuses on any doubt (dirty, unpushed, no upstream, branch moved after the PR, stacked PR open, live process inside).
