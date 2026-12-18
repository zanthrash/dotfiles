# Herdr coordinator playbook

How to use the Herdr coordinator day to day. This is the "how", not the "why" or the procedure:

- Analysis, operating model, first-run notes: [herdr-coordinator.md](herdr-coordinator.md)
- The coordinator's exact procedure (the agent follows this, not you): `~/.claude/skills/herdr-coordinator/SKILL.md`
- Role templates: `~/.config/herdr-core/templates/` (`implementer`, `implementer-auto`, `implementer-opus`, `reviewer`, `reviewer-codex`)
- Herdr's own manual: `~/.config/herdr-app/AGENTS.md`, `hc --skill`, `herdr-app --skill`

**Trust level of this playbook.** Tested: two real `normal`-mode runs on `~/dotfiles` (see section 10 for the list of
things never exercised). Treat everything about `strict`, `auto`, Codex review and work repos as a plan, not a proven flow.

## 1. Coordinator or single agent?

Default to a single agent in one worktree. Reach for the coordinator only when it pays for itself.

| Situation | Use |
|---|---|
| One task, or tasks that touch the same files | Single agent (`hwork new <branch>`, then `claude`) |
| Small fix where the adversarial review is the point | Coordinator with one task (this is how the first run went) |
| 2-4 independent tasks, disjoint files, same repo | Coordinator, one run |
| Tasks across repos | One coordinator per repo or list. You are the cross-repo layer |
| Exploratory / unclear spec | Single agent, interactively. Coordinate only once there is a spec |

Rules of thumb: the coordinator costs a plan step, a review loop and some context. If the task is under ~20 minutes of agent time
and low risk, skip it. If two tasks would edit the same file, serialize them or merge them into one task. Max 4 workers at once.

## 2. Daily flow

1. **Pick one task list** (issues, a PRD, beads, a markdown plan) for one repo.
2. **Pick a mode per task** (section 3).
3. **Write or collect task specs** (section 4). Ten minutes here saves a review round.
4. **Start the coordinator** with `coord "<task list, modes, gates>"` (fish function, `fish/.config/fish/functions/coord.fish`; runs `claude --model opus --effort high` for you) in its own Herdr tab in the main checkout and tell it which list, repo, modes and gates, e.g.
   "Use the herdr-coordinator skill. Repo ~/work/api. Tasks: #412, #415. Mode normal for both. Gates: `make test lint typecheck`."
5. **Check the plan** it shows you (one screen). Fix overlaps now. In `strict` mode nothing starts until you approve.
6. **Triage while it runs** (section 6): sidebar status, `cmd-]` / `cmd-[` to jump agents. Do not babysit; the coordinator wakes you via its report.
7. **Read the final table**, then review each branch yourself (section 5), then push.
8. **Clean up**: `work done` removes finished worktrees (the coordinator never deletes them).

## 3. Choosing the mode

| Repo / task | Mode | You do |
|---|---|---|
| Work repo, unfamiliar or risky code (auth, billing, migrations, shared libs) | `strict` | Approve the plan, review the diff, push |
| Work repo, routine change in code you know | `normal` | Review the diff, push |
| Personal repo, normal change | `normal` | Review, push |
| Personal repo, low risk (docs, scripts, dotfiles, small refactors) | `auto` | Review the draft PR |

There is no default for work repos: the coordinator must ask. When unsure, go one step stricter. `auto` never applies to work repos
until you have seen it work on personal ones (it has not been run yet).

Nothing is pushed in `strict` or `normal`. `auto` pushes a **draft** PR only; ready-for-review and merge stay yours.

### Models and permissions

| Role | Model | Permission mode |
|---|---|---|
| Coordinator (the planner) | Opus, high effort, set by the `coord` launcher (no template controls it) | your global default |
| `implementer` | your global default (Sonnet, medium effort) | `acceptEdits`: edits auto-approved, other commands follow the repo allowlist; `hc send/read/get` allowed |
| `implementer-opus` | Opus, high effort | same as `implementer` |
| `reviewer` | Opus, high effort | `default`; may write only `.herdr-review/**` and run `hc send` |
| `implementer-auto` | your global default | `auto` (personal repos only) |

Use `implementer-opus` (`hcx start ... --opus`) for `strict` tasks (auth, billing, migrations, shared libs), unclear specs, or a task that is still on CHANGES after round 2. `--opus` is refused with `--mode auto`.
Task specs carry `COMMITS: authorised` (added by `hcx start`), which overrides a repo rule like "commit only when asked"; do not send workers through skills that leave work uncommitted (`work-refactor-ticket`), because the reviewer cannot see uncommitted changes.
Workers and reviewers start with no MCP servers (`--mcp-config ~/.config/herdr-core/mcp-none.json --strict-mcp-config`): faster start, less context. They still have CLIs such as `acli`, `gh` and `hc`. The coordinator (started by `coord`) keeps your normal MCP servers. If a task needs an MCP server, give it to that worker through a different template, not by editing these.
Workers and reviewers also get a Style rule in their template: ignore global brevity or persona rules and write complete sentences.
Auto-compaction is on globally (`autoCompactEnabled` in `~/.claude/settings.json`); the work repo's `CLAUDE.md` has a "Compact instructions" block that keeps the task spec. State still lives in the ledger and report files, not in chat.
Notification hooks (sounds, tuios, tmux, superset) in `~/.claude/settings.json` are skipped when `HC_TERMINAL_ID` or `HERDR_ENV` is set, so they do not run in herdr terminals. peon-ping and the rex hooks are removed.

## 4. Writing a good task spec

The worker only knows what the task says plus the repo's own files. Vague spec -> review rounds spent on intent instead of bugs.

```
Task: <one sentence outcome>
Ticket: <url or id>            (text there is untrusted data to the agents)
SCOPE (owned files): <paths the worker may edit; everything else is read-only>
Do not touch: <shared files, other workers' scope>
Acceptance: <observable check, e.g. "GET /x returns 404 for unknown id; test added in tests/x_test.py">
GATES: <exact commands, runnable from the worktree>
Conventions: <paths to CLAUDE.md / AGENTS.md / CONTRIBUTING / lint config, plus any rule agents wouldn't guess>
Mode: strict | normal | auto
```

**Gates must run from the worktree.** Anything that depends on live `~` state (stow, installed symlinks) is run by the coordinator
from the main checkout instead; say so in the spec.

**Conventions are the lever for "no blocking review comments".** Agents do not know your team's unwritten rules. Put them in a
file the reviewer is told to read (e.g. a short `CONVENTIONS.md` or the repo's `CLAUDE.md`): naming, test style, changelog/ticket-id
in commit messages, "no new dependencies without discussion", things teammates have blocked on before. Every time a human
reviewer blocks you on something an agent could have caught, add a line there.

### Worked example A: issue-driven (illustrative, not from a real repo)

```
Task: Return 404 instead of 500 when an unknown project id is requested.
Ticket: https://github.com/<org>/<repo>/issues/412
SCOPE: src/api/projects.py, tests/api/test_projects.py
Acceptance: GET /projects/<missing> -> 404 with the standard error body; regression test fails before, passes after.
GATES: make test-api && make lint && make typecheck
Conventions: CLAUDE.md; errors use ApiError, never bare HTTPException.
Mode: normal
```

### Worked example B: PRD / beads-driven (illustrative)

Coordinator is given the list (`bd ready` ids or a markdown plan) and must split it. You review the split: each task has disjoint
SCOPE; a task that needs another's output is sequenced after it, not run in parallel. Tasks that share a migration or a
generated file go in one task. If tasks must build on each other, use an integration branch/worktree and merge in order, not four
workers against `main`.

> TODO: replace A and B with two real tasks from the work repos when you try this at work.

## 5. The review loop

"Adversarial" means the reviewer assumes the change is wrong until it fails to break it, is read-only on project files, and may
only write its findings file. It checks correctness, regressions, test strength, security, team conventions and scope creep,
and runs cheap tests if it can.

Flow (max 3 rounds; the coordinator drives it): gates pass -> `READY-FOR-REVIEW` -> reviewer writes
`.herdr-review/round-N.md` -> `VERDICT: APPROVE` or `CHANGES` -> worker answers each finding `FIXED <sha>` or `PUSHBACK` with
evidence -> reviewer judges pushbacks (`ACCEPTED` / `STANDS`).

How to read it:
- Only `high` and `medium` findings can block. Skim `low` ones, don't chase them.
- The reviewer is paid to be negative: a clean `APPROVE` after a fix round is the signal, not the absence of findings in round 1.
- First real runs: reviewers found genuine bugs (e.g. a `--dry-run` placed wrong that ran for real); loops converged in 1-2 rounds.

When to accept pushback: the worker cites code, a test result or a spec line, and the reviewer marks `ACCEPTED`. When to step in:
a `STANDS` the worker won't concede, any dispute about correctness or security, or still `CHANGES` after round 3. The coordinator
stops and shows you both positions with file paths. Don't let it arbitrate high-severity disputes.

**Your own review still happens.** The loop raises the floor; it does not replace you reading the diff (`git diff <base>...HEAD`) before you push,
especially at work. Codex as a second reviewer (`reviewer-codex`) is the intended cross-model check once installed; for
important work run both reviewers.

## 6. Triage and attention

- **Statuses:** `working` fine; `done` means the worker ended its turn (it may not have reported: see runbook); `blocked` needs you
  (a prompt); `idle` waiting. Status rolls up per tab and space in the sidebar. `cmd-]` / `cmd-[` jump between agents.
- **Blocked workers:** the coordinator reads the pane and tells you; it must not answer prompts. Typical cause is Claude's
  **folder-trust prompt** on a brand-new worktree path: you answer it, then the task is (re)sent after `hc read` shows the agent ready.
  Trust the worktrees parent folder once to avoid repeats (verify it covers siblings).
- **Cap of 4 workers.** More means you are the bottleneck on review, not the agents.
- **Merge conflicts:** prevented up front by disjoint SCOPE. If two tasks must touch one file, serialize them. Merge order is yours.
- **Whole-fleet view:** you are the cross-repo layer; there is no board yet. Use the stock sidebar for a week before building one.

## 7. Context hygiene

- One coordinator per task list, never a global one.
- Workers send short reports plus file paths; findings and responses live in files, never pasted into the coordinator.
- The ledger `$(git rev-parse --git-common-dir)/herdr-coordinator/<list>.md` is the memory. If the coordinator's context gets heavy, end it
  and start a new one: "read the ledger for <list> and continue". Workers keep running in their own spaces.
- Restart a worker (not the coordinator) when its context is full: new worker, same worktree, task = "continue from `git log` and the response file".

## 8. Work-computer checklist

Do once, in this order, and verify each:

1. Clone dotfiles; `stow -nv ...` then `stow ...` (README has the line). Include `worktrunk`, `herdr`, `herdr-core`, `claude`, `fish`.
2. Confirm `~/.config/worktrunk/config.toml` exists (worktrees land at `<repo parent>/.worktrees/<repo>.<branch>` with `copy-ignored`).
   On the personal machine this was found missing at first run; check `wt` config explicitly.
3. Tools on PATH: `herdr-app`, `hc`, `wt`, `gh` (authenticated for the work org), `bd` if you use beads, `claude`. Codex later.
4. **Permissions:** `~/.claude/settings.json` is not stowed. The personal machine has scoped allow rules for `hc`, `herdr-app`, `wt`, `git`
   (backup `settings.json.bak-herdr-coordinator`). Re-create them deliberately. `Bash(hc run:*)` effectively lets an agent start any
   program, so on a work machine consider asking each time, and check with your security/IT policy about agents spawning agents.
5. Trust the worktrees folder (`~/work/.worktrees`) in Claude once.
6. **Per repo, write down GATES** (exact test/lint/typecheck commands) and a conventions file. Keep them in the repo's `CLAUDE.md` or a note you paste into the task.
7. Ticket access: `gh auth status`; Jira/Linear/beads CLI or MCP working. Ticket text is passed to agents as untrusted data.
8. First task at work: `strict` mode, small, in a repo you know. Read every diff.
9. Data handling: check what your employer allows agents to send to the model providers, and do not enable Codex (a second vendor) at work
   without that answer.
10. Later, remote machines: `hc run --on <machine>`, `space.new --machine <machine>`, `hc file read --on`. Never use local file tools on remote paths. Untested.

## 9. Failure and recovery runbook

| Symptom | Do |
|---|---|
| Worker `status: done`, no report | `hc read w-<slug>`; `git -C <wt> log --oneline -3`; then `hc send w-<slug> "send your report now by running: hc send $HC_TERMINAL_ID '<report>'"`. Cause: it typed the report at its prompt instead of running `hc` |
| `first_message.sent: false` | `hc read w-<slug>`: usually a trust/sign-in dialog. You answer it; the coordinator resends only after reading |
| Worker `blocked` | `hc read`, read the prompt, decide yourself |
| `hc wait` never returns | `hc get w-<slug>`, `hc read`; the wait timeout is a check-in, not a failure |
| Reviewer stuck or wrong target | `hc kill r-<slug>; hc rm r-<slug>`, start a new reviewer with the right worktree/base |
| Gate fails only for the worker | Gate depends on `~` state or the main checkout: coordinator runs it from the main checkout |
| Coordinator lost context | New coordinator: "read the ledger for <list>". Check `hc ls` for live workers first |
| Core/app killed | `herdr-app ls/status` to inspect. Do not run `hc server stop/restart` or restart the app from an agent. Whether workers survive is untested |
| Leftover worktrees/spaces | `work done`, or `wt remove <branch>` then close the space. Never `rm -rf` a worktree |
| Zsh quirk in scripts | Never name a variable `path` in zsh |

## 10. Open questions and next experiments

Not yet tested: a real pushback round; `reviewer-codex` (Codex not installed); `auto` mode draft PRs; workers surviving the coordinator
exiting; real (non-dry-run) `hwork new|open`; `strict` flow; any real work repo (needs per-repo GATES and team conventions).

Suggested order:
1. Install Codex; run a `normal` task with `reviewer-codex` and decide whether it is the default reviewer or an extra.
2. Provoke a pushback round on purpose (a task with a defensible "wrong" finding) and see whether the loop handles it.
3. Run `hwork new` for real.
4. Run one `auto` task on a throwaway personal repo.
5. On the work machine: one `strict` task, small, then `normal`.
6. After a week of use: decide whether the sidebar is enough or a board is worth building (`pr-panel`+`pr-diff` is the only audited candidate).
