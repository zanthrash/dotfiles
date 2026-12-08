# ticket-lab

Helper agents for taking a ticket to a small, shippable PR, plus the tests that prove each one works.

- `agents/`: the helper agents (a Claude Code plugin). Today: `intent-validator`.
- `labs/<name>/`: one lab per subject. Hypothesis, eval cases, dated results. Run with `bin/lab <name>`; exits non-zero below threshold (checked 2026-12-07 with a deliberately failing case).
- `skills/ticket`, `skills/submit`: the `/ticket` and `/submit` skills (symlinked into `claude/.claude/skills`). `bin/submit-tools` backs `/submit` (last Jira key, safe branch rename, PR base). `bin/ready` computes the ready set for it; `bin/new-worktree` creates worktrees (used by the Herdr worktree-creator mod and by fan-out).
- `bin/board`: read-only view of everything in flight across `~/work`, `~/play` and `~/spike` (override with `--roots` or `BOARD_ROOTS`). Rows group by Jira key (branch prefix, else PR-title prefix); `ticket-NN` is the unit. Computed live from git, `gh` and worktrees; `--no-pr` for offline. Tests: `python3 -I -m unittest discover -s board`.
- `bin/cleanup`: removes worktrees and local branches whose PR merged. Dry run by default; `--apply` to act; `--remote` also deletes the remote branch. Refuses on any doubt (dirty, unpushed, no upstream, branch moved after the PR, stacked PR open, live process inside).

## Setting up another machine

1. Clone dotfiles to `~/dotfiles` (the skills and the Herdr mod call `~/dotfiles/ticket-lab/bin/...`).
2. `cd ~/dotfiles && stow claude` links `/ticket`, `/submit` and the `intent-validator` agent into `~/.claude`.
3. Herdr mod: `herdr-setup/setup` links it with the rest of the Herdr config (do not stow the whole herdr package). By hand: `ln -s ../../../dotfiles/herdr/.config/herdr-app/mods/worktree-creator ~/.config/herdr-app/mods/worktree-creator`.
4. `ticket-lab/bin/doctor` checks the rest and prints a fix for anything missing. Needed: git, python3, node, `wt` (`brew install worktrunk`). Optional: `gh`, `acli`, `bd`, `herdr-app`.
5. Optional per-machine file `~/.config/herdr-app/worktree-creator.json` (not in dotfiles): `{"roots": ["~/work", "~/play"], "node": "/path/to/node"}`. Without it the roots are `~/work`, `~/play`, `~/spike`, and node is found in the usual Homebrew and fnm places.
