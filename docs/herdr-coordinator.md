# Herdr coordinator pattern: workflow analysis (2026-12-05)

## Your workflow, as interviewed

- ~12 work repos, 1-6 worktrees each (up to ~70 live). Claude Code for work; Claude + Codex for personal (Codex not installed yet).
- Came from tmux/sesh where a session = a worktree. Task sources: GitHub issues/PRs, Jira/Linear, PRDs, beads/markdown.
- Pain: losing track of agents, context blowup, review bottleneck, merge conflicts.
- Goal: submit work with high confidence it works, breaks nothing, and draws no blocking review comments. Local tests/lint/typecheck
  exist; team conventions exist but agents don't know them; adversarial review wanted before commit/push, with the implementer
  addressing or pushing back. Autonomy varies by task and repo. Remote agents later.

## What Herdr gives you (verified against the installed app)

| Need | Mechanism |
|---|---|
| Delegation | `hc run --bg <template> "task"`; workers report with `hc send $HC_TERMINAL_ID`; `hc wait --children any|all`; templates in `~/.config/herdr-core/templates` |
| Fleet visibility | Agent status working / blocked / done / idle (OSC 7501) rolled up per tab and space; sidebar nests worktree spaces under repos; `cmd-]` / `cmd-[` jump agents; sounds + toasts |
| Isolation | One worktree per task, one space per worktree |
| Remote later | `hc run --on`, `space.new --machine`, `hc file read --on` |

**Observed in a probe:** `hc run --bg --outlive-parent --label herdr.space=<id> --label herdr.tab=<id> <template> "task"` places the worker
in that space as a real pane, with the caller as parent and `die_with_parent: false`. A second probe in an already-trusted folder confirmed task delivery, the worker's `hc send` report, and `hc wait --children any` returning on it. Not yet observed: survival after the caller exits.
**Hazard found:** a brand-new worktree path triggers Claude's folder-trust prompt; the first message is not sent
(`first_message.sent: false`). The skill makes the coordinator tell the human instead of answering it.

## Operating model

1. One space per worktree, made by `wt` (keeps `copy-ignored`), not by Herdr's New-worktree dialog. `hcx start` closes the throwaway shell pane `space.new` creates once the worker is adopted into the tab, so the tab holds just the worker (and later the reviewer); open a shell there on demand.
2. One coordinator per task list; never a global one (72 worktrees would recreate the context blowup). You are the cross-repo layer.
3. Coordinator takes in short reports and file paths only; keeps a ledger in `.git/herdr-coordinator/` so a context reset loses nothing.
4. Per-task mode: `strict` (plan, then approval), `normal` (stop at local commits), `auto` (draft PR, personal only).
5. Review gate: local gates -> adversarial reviewer (Codex when available) writes findings -> implementer FIXED/PUSHBACK per finding
   -> reviewer judges pushbacks -> max 3 rounds, then escalate to the human with both positions.
6. Nothing is pushed in strict/normal; auto only pushes a draft PR.

## Built

- `~/dotfiles/herdr-core/` (stowed): templates `implementer` (Sonnet, acceptEdits), `implementer-auto`, `implementer-opus` (Opus, for strict or risky tasks), `reviewer` (Opus, high effort), `reviewer-codex`; `roles/` (per-role Claude settings and the report-guard hook); `bin/hcx` (the driver CLI, with `hcx.example.toml` for per-repo config; see the review doc status).
- `~/.claude/skills/herdr-coordinator/SKILL.md`: the coordinator procedure.
- `~/dotfiles/herdr/.config/herdr-app/AGENTS.local.md`: setup notes for future agents.

**Not yet tested end to end:** survival of workers after the coordinator exits, a full implementer -> reviewer -> pushback loop on a real repo, `reviewer-codex` (codex not installed),
`auto` mode's draft PR, and whether `wt switch` prompts for hook approval from a non-interactive shell. Run the first real task in `normal` mode on a personal repo and watch it.

## Community research

~1,285 `herdr-mod` and ~762 `herdr-layout` repos exist; mostly themes. No existing mod gives a cross-repo board grouped by repo/worktree
or dispatches from issues/beads. Closest: petekp/coordinator (Claude skill + Python, auto-updating installer), quaresc/cockpit
(agent + ticket/PR/CI list), AkaraChen/2code (worktree-grouped sidebar), munza/herdr-mods (PR/issue panels). Not installed.

### allen-hsu/herdr-ranch (audited from source, not installed)

- Good: role templates and Maker/Checker, Leader/Workers, Arena, Research->Build playbooks; sound `hc` hygiene; Inspector (context %),
  PR panel with injection guard, agent restore after reboot.
- Gaps for us: hardcoded `~/.herdr/worktrees` (skips `wt` copy-ignored); everything in `--permission-mode auto`; no autonomy modes,
  no local-gates step, no pushback path; reviews in `/tmp`; workers die with the lead and are not given their own spaces; Claude-centric monitoring.
- Risk: `usage-bar` reads keychain tokens and calls undocumented vendor endpoints; the installer edits keys, Claude/Codex settings, shell rc;
  four mods are frozen clones of Herdr's shipped mods with unestablished licenses.
- Mod audit: `pr-panel`+`pr-diff` clean (read-only `gh`, never auto-pushes, skips fork checkouts) but hardcodes worktree path;
  `space-board` read-only but drags in transcript/credential-adjacent libs; `space-folders` skip (1,233-line frozen clone of `spaces`).

## First real run (2026-12-05, `normal` mode, dotfiles README stow-command fix)

Worked: `wt` worktree, own space, template worker with labels, task delivery (no trust prompt: a worktree of an already-trusted repo
was trusted), commit, reviewer started in the same worktree, findings file written inside the worktree, `VERDICT: APPROVE` report,
approval sent to the worker, final report received. Nothing pushed; branch `docs/readme-stow-packages` (8d6672b) awaits the human.

Broke / learned:
- The worker's first `READY-FOR-REVIEW` never ran (it typed it at its prompt and ended its turn). `hc wait` returned `status: done`
  with no message. Fix: templates now say `hc` is a shell command; the task carries `Coordinator: <address>`; the skill says how to recover.
- The coordinator's gate (`stow -nv` from the worktree) was wrong: it conflicts with symlinks pointing at the main checkout. Gates that
  depend on live `~` state are run by the coordinator from the main checkout.
- The worker UI showed auto permission mode even though the template is plain `claude` (user-level default); check if that is intended.
- `wt switch --create` put the worktree at `~/dotfiles.<branch>`, not `~/.worktrees/<repo>.<branch>`: `~/.config/worktrunk/config.toml` does not exist, so the `worktrunk` stow package is not linked on this machine and neither the path template nor `copy-ignored` is active. Run `stow worktrunk` to activate it (not done: your call).

## Next steps (in order)

1. Run one real task end to end in `normal` mode; fix the templates/skill from what breaks.
2. Pre-trust `~/work/.worktrees` (verify whether trusting the parent covers children) to avoid the trust prompt.
3. Install Codex, test `reviewer-codex`.
4. Use the stock sidebar for a week; only then decide on a board. If needed: stage `pr-panel` in isolation (patch the worktree path),
   and write a small board mod over `hc ls` + `gh` + `git worktree list` without the transcript/account libs.
5. Add a beads/issue-source adapter to the skill once step 1 shows what the task spec needs.
