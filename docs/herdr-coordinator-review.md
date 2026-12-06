# Herdr coordinator: design review (2026-12-06)

Question: is the coordinator pattern, as built, the best way to use Herdr? Reviewed at HEAD `52b8e04`
(the handoff said `7e7ab86`; the ranch layout, board, inspector and PR panel landed since, and this review judges against them).
Background and run notes: [herdr-coordinator.md](herdr-coordinator.md). Skill: `claude/.claude/skills/herdr-coordinator/SKILL.md`.

## Summary

| # | Question | Verdict |
|---|---|---|
| 1 | Follows multi-agent best practice? | **Acceptable in shape, weak in enforcement.** Right patterns (orchestrator-workers + evaluator-optimizer, isolated worktrees, one coordinator per list), but every guarantee is prose. |
| 2 | Extensible? | **Weak.** Roles, gates, task sources and per-repo defaults all live in one skill file. |
| 3 | Configurable from Herdr? | **Weak.** Nothing is reachable from the app. Herdr can do more than we use. |
| 4 | Right visibility for the human? | **Acceptable for agents, weak for tasks.** The ranch views show agent state; nothing shows task, mode, review round or "awaiting your decision". |

Overall: keep the architecture (coordinator agent + templates + worktree/space per task). Move the parts that must not fail
(state, handshake, caps, role permissions, stuck detection) out of prose into small deterministic code and Claude Code settings.
Do not redesign the loop around the `Workflow` tool yet (see Q1).

## Defects verified locally (fix first)

1. **The skill tells the agent to clobber PATH.** `SKILL.md:50` does `path=$(...)` and lines 59 and 89 use `"$path"`. In zsh `path` is tied to `PATH`.
   Verified: `zsh -c 'path=/x; echo $PATH'` prints `/x`. The Bash tool here runs zsh. This is the likely cause of the PATH clobber seen in the run, and the skill causes it.
   Fix: rename to `wtpath`, and tell the coordinator to treat `path`, `status`, `pwd` as reserved in zsh.
2. **The ledger did not hold state.** `.git/herdr-coordinator/readme-and-hwork.md` has two rows, both `state=started`, `round=0`, `last` empty,
   although both tasks finished (README section merged as `7e7ab86`; `hwork.fish` is on main). "Update after every event" was not followed.
   It matters more because `autoCompactEnabled: false` is set: a coordinator on a long list will hit the context limit and stop rather than compact, so recovery from the ledger is the only path, and the ledger was stale. (Resume after reset is untested.)
3. **Role permissions are prose.** `reviewer` is plain `claude`; "READ-ONLY on project files" is a sentence. `reviewer-codex` runs `-s workspace-write`, which allows writing project files.
   `implementer` says "ask-first permissions" but the worker UI showed auto mode. No `defaultMode`/`permissionMode` appears in `~/.claude/settings.json`; I did not find where auto came from
   (not found in `.claude/` either), so the template description is unverified at best. Enforcement exists: Claude Code evaluates "deny, then ask, then allow", and a denied tool cannot be re-allowed at another level
   (permissions docs). Caveat from the same docs: Bash can still write files, so deny rules for Edit/Write do not make a reviewer truly read-only without a sandbox.
4. **Global allow `Bash(hc run:*)` defeats the read-only reviewer.** `hc run` takes an arbitrary command, the allow applies to every Claude session on the machine, and `skipDangerousModePermissionPrompt: true` is set
   (`~/.claude/settings.json`). A reviewer with Edit/Write denied could still run `hc run claude --dangerously-skip-permissions ...` with no prompt. "Workers and reviewers never start agents" is only a sentence.
   Fix: each role's settings deny `Bash(hc run:*)`, `hc kill`, `hc rm`, `hc interrupt` (deny beats allow at any level). Prefix rules can be dodged through `sh -c`, so this raises the bar; it is not a sandbox.
5. **Worker compliance failure** (no report sent) was patched with more prose. Prose already failed once.

## Q1. Best practices

**Verdict: acceptable shape, weak enforcement.**

Sources (fetched this session):
- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents): workflows are "orchestrated through predefined code paths", agents "dynamically direct their own processes"; "find the simplest solution possible"; workflows give "predictability and consistency for well-defined tasks".
  Orchestrator-workers fits "coding changes across files"; evaluator-optimizer fits "clear evaluation criteria" with iterative refinement.
- Anthropic, [multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system): "agents are stateful and errors compound"; they resume from checkpoints and use "deterministic safeguards like retry logic and regular checkpoints"; the lead "saves its plan to Memory";
  each subagent needs "an objective, an output format, guidance on the tools and sources to use, and clear task boundaries"; multi-agent uses about 15x the tokens of chat; domains with shared context or many dependencies are a poor fit, and "most coding tasks involve fewer truly parallelizable tasks than research".
- Claude Code docs (hooks, permissions, subagents): Stop hooks can block ending a turn (exit code 2 or `decision: "block"`); deny rules override allow.
- Prior art: [petekp/coordinator](https://github.com/petekp/coordinator) (README, `skills/coordinator/SKILL.md`, `fleet.md`, `scripts/`; read via `gh`, not run).

What we do right:
- Orchestrator-workers with an evaluator-optimizer loop is the textbook fit for "implement, review, fix", and the reviewer loop did find a real bug (a misplaced `--dry-run` that ran for real).
- Subagent scope is explicit (SCOPE, GATES, TASK, MODE, Coordinator address), matching the "objective, boundaries, output format" advice.
- Isolation: worktree + space per task, one coordinator per list, short reports and file paths only. This avoids the shared-context problem the research post warns about.
- Max 3 review rounds then escalate; untrusted ticket text; never push in strict/normal.

Where we fall short (compare petekp/coordinator, which keeps the LLM for judgment and moves mechanics into stdlib Python):

| Concern | Ours | petekp/coordinator |
|---|---|---|
| Worker cap | "Max 4" in prose | `delegate_cap.py` returns ALLOWED/REFUSED before every start and message; `hc run` directly is forbidden |
| State | Markdown ledger the agent edits (and did not update) | Notes file with script-parsed fixed formats; watcher JSON; `hc` labels as state |
| Waiting | `hc wait`, default 180 s check-in | `fleet_watch.py` polls every 5 s, wakes the coordinator on settled/gone/unknown/failed checks |
| Stuck worker | Manual `hc read` | `UNKNOWN_SECONDS=300`, `gone`, `--resume <session>`, stop after two failed starts |
| Worker report | Asked to `hc send`; failed once | Worker writes `REPORT.md` and ends its turn; the watcher wakes the coordinator (no message needed) |
| Review | Adversarial reviewer loop (better than theirs) | Coordinator verifies the diff against the brief; no separate reviewer |

Two ideas to take from it: (a) **the end-of-turn is the report**. Make completion detectable from state (`hc` status `done` + a report file), not from a message the worker may forget. (b) **Scripts enforce, the LLM judges.**

Should the loop be a `Workflow` script? Not now. From its tool description: it is deterministic and scripted, but needs explicit per-run opt-in and runs in the background (its default size guideline is under 10 agents per run; that is a configurable guideline, not a limit).
Its workers are Claude Code subagents inside the coordinator session, not `hc` terminals the human can attach to in Herdr, and they end with that session; hc's own guidance says to run agents interactively and keep them attachable. It also does not know about worktrees, spaces or `hc` templates. I did not run it or load `workflow-authoring`.
Revisit only if a pure batch (e.g. N independent review passes) is wanted. The cheaper determinism is a small driver CLI over `hc` (Target architecture below).

Honest caveat on the research post: it studies read-only research tasks, where parallelism pays. For coding it says parallelism is rarer. That supports the current default (few workers, review loop as the quality lever), and argues against raising the 4-worker cap.

## Q2. Extensible?

**Verdict: weak.**

- Adding a reviewer role (security, tests, conventions) means a new template plus editing section 5 of the skill; the loop assumes exactly one reviewer (`r-<slug>`, `round-N.md`).
- Task sources (issues, Jira/Linear, PRD, beads) are named in "Inputs" with no adapter; the coordinator improvises per run.
- Per-repo defaults (GATES, conventions files, base branch, default mode, reviewer choice) have no home. The coordinator re-derives them each time ("read package scripts... if unclear, ask").
- Three templates repeat the same rules by hand (`implementer-auto` says "restated here in full"). They will drift.
- Review conventions are only as good as the paths passed in the task string.

Recommendations: per-repo config file (below); roles as templates with a declared contract (inputs, output file, verdict format) so the loop iterates a list of reviewers; task-source adapters as tiny scripts that emit a normalized task (`id, title, body, url, acceptance`), with ticket text passed by id and kept untrusted.

## Q3. Configurable from Herdr?

**Verdict: weak.** Today modes, cap, templates and gates are only in skill prose and prompts. What Herdr can already do (read from `herdr.d.ts` and `hc --skill`):
- Mods can `run(name, args)` actions, `exec(cmd, args)` processes, list `agents()` and `terminals()` (including `parent`), `notify`, `setShared`, `setAgentOrder`.
- `hc` has labels, templates, `wait` with timeouts, and `draft_wait` config; `hc run --label` places workers in a given space/tab.
- Palette entries, keys and layout options exist (cmd-shift-p, `keys.json`).

None of these are used for coordination. Missing: "start coordinator for this task list", "set mode/cap", "approve / reject / send back", "open the findings file".

## Q4. Visibility

**Verdict: acceptable for agents, weak for tasks.**

Now exists (ranch layout, not in the handoff): sidebar chips All / Working / Needs you / Done / Idle, per-agent context size with green/amber/red zones and a "reset?" flag,
board (cmd-shift-b) with cards by state, PR panel, inspector. `board-ranch` groups by agent status only; I found no use of labels, templates, parent, mode or review round in it
(`grep` for label/template/parent/coordinator/mode/round shows only status labels). So:
- No task view: which task is in which mode, which round, who is waiting on whom.
- No "needs your decision" queue separate from `blocked` (permission prompt). A reviewer-vs-implementer standoff or a strict-mode plan awaiting approval looks like `idle`.
- Reviewers and workers are panes in the task's tab; the sidebar nests by space, which scales to ~70 worktrees only because most are idle. A cap on visible/active work and an "attention" sort is what keeps it usable; chips already help.
- No per-task cost view (the inspector has no session cost; its price table is estimated).

## Ranked recommendations (value vs effort)

| Rank | Change | Value | Effort |
|---|---|---|---|
| 1 | Fix `path` variable in the skill; add "reserved zsh names" note | Removes a real PATH-clobber bug | minutes |
| 2 | **Per-role settings files**, passed in the template `command`: e.g. `claude --settings ~/.config/herdr-core/roles/reviewer.json`. `claude --help` confirms `--settings <file-or-json>` ("Settings file or JSON string to load more settings from"). Reviewer file: deny NotebookEdit and (Edit/Write cannot be denied while `.herdr-review/` must stay writable; see Status) `Bash(hc run:*)`, `hc kill`, `hc rm`, `hc interrupt`; implementer file: same hc denies. Drop `workspace-write` for Codex review. Set the permission mode explicitly in the file or flag; the origin of the observed auto mode is unknown | Turns prose into guarantees for the hc/git denies (partial for reviewer file writes); closes the `hc run` bypass (defect 4); also replaces the global-allow concern | small |
| 3 | Stop hook for workers, in the same per-role settings file: block end-of-turn until a report exists (exit 2 or `decision: "block"` is documented). Loop guard: `stop_hook_active` is true when already continuing because of a stop hook, and the docs mention a cap of 8 consecutive continuations (both from a summarized read, not verbatim; the rest of the Stop section was not read). Whether hooks supplied via `--settings` fire alongside user hooks is plausible (settings merge) but untested: test it first. Fallback: a worktree `.claude/settings.local.json` written by the driver | Fixes the one observed compliance failure deterministically | small-medium |
| 4 | Driver CLI (`hcx`, shell or Python stdlib) for the mechanics: `start <slug>` (wt + space + labeled worker + cap check), `status` (derive from `hc ls` + `git` + `.herdr-review/`), `review <slug>`, `ledger` as generated output, not hand-edited | Cap, state and recovery become code; coordinator keeps judgment | medium |
| 5 | Report-as-file: worker writes `.herdr-review/report.md` (or REPORT.md) and ends its turn; coordinator wakes on `hc wait` `done` and reads the file. Keep `hc send` as optional | Removes dependence on a message | small |
| 6 | Per-repo `.herdr-coordinator.toml` (gates, base branch, default mode, conventions paths, reviewer list); read by the driver | Extensibility, less asking | small |
| 7 | Stuck/lost-worker rules in the driver (no status for N minutes, `gone`, resume once, then escalate) | Matches prior art | small-medium |
| 8 | Visibility mod: task board from labels + driver state (`herdr.task`, `herdr.mode`, `herdr.round`, `needs=human`), plus a palette entry for approve / send back / open findings | Closes the real gap in Q4; do after the driver exists | medium |
| 9 | Narrow the global `hc run:*` allow to coordinator sessions (role file for the coordinator) | Safety | small |
| 10 | Task-source adapters, specialist reviewers | Only when a real list needs them | later |

## Target architecture

```text
Human ── Herdr mod (task board, palette: start / approve / send back / open findings)
            │ reads labels + driver state; calls the driver via exec
         Driver CLI (deterministic): cap, start, status, recover, ledger, review rounds
            │ calls wt, herdr-app, hc; reads .herdr-coordinator.toml per repo
         Coordinator agent + thin skill (judgment only: split tasks, read reports, decide, escalate)
            │ hc run (via driver)
         Templates: implementer / reviewer(s), each launched with its own --settings role file (deny rules + Stop hook ensures a report)
```

The skill shrinks to: how to plan, how to read a report, when to escalate. Everything with a number or a state machine moves to the driver.

## Staged migration

1. **Now (minutes):** rank 1; correct the skill text about ledger updates; record that reviewer read-only is only partly enforced (see Status).
2. **Next (a session):** ranks 2, 3 and 5 on the templates; test on one personal repo in `normal` mode, including a pushback round and a worker that tries to end without a report.
3. **Then:** ranks 4, 6, 7 as the driver, behind the same skill (skill calls the driver; old prose path kept for one release). Test resume after a context reset.
4. **Then:** rank 8 once the driver publishes state; keep the board display-only plus a few palette actions.
5. **Later:** work-repo trial (more oversight, `strict` default), Codex reviewer, remote `--on`, adapters.

## Not verified / limits of this review

- Not observed: pushback round, `strict` and `auto` modes, workers surviving coordinator exit, real `hwork new|open`, any work repo, remote machines, ledger resume after reset, Codex.
- Stop hook details (`stop_hook_active`, 8-continuation cap, exact blocking fields) come from a summarized read; the Stop section was not read verbatim. Hooks added through `--settings` were not tested.
- `--allowedTools` syntax and the permission-modes page were not read; only `--disallowedTools` and the permissions page.
- Where workers' auto permission mode came from is unknown (no `defaultMode` in `~/.claude/settings.json`).
- petekp/coordinator: `delegate_cap.py` and `sweep.py` were not read in full. Nothing was run.
- Worker-count and cost claims are from Anthropic's research post (research tasks), not measured here.
- I did not run `Workflow`; the assessment is from its tool description.

## Status (2026-12-06, branch feat/role-settings)

- Rank 1 done in a prototype: `path` renamed `wtpath` in SKILL.md, with a note on reserved zsh names.
- Rank 2 prototyped: `herdr-core/.config/herdr-core/roles/{reviewer,implementer,implementer-auto}.json`, wired into the templates with `claude --settings ~/.config/herdr-core/roles/<role>.json` (`hc` expands `~` and `$HOME` in a template command). `implementer.json` also denies `Bash(git push:*)` (beyond the original spec; `gh pr create` is not denied, so cover is partial); auto mode uses `implementer-auto.json` without it. Order: merge, then `stow herdr-core`; until then templates fail to start (the skill preflight checks for the files). Check: `for f in herdr-core/.config/herdr-core/roles/*.json; do python3 -m json.tool $f >/dev/null && echo ok $f; done`, plus a `claude --settings <file> -p` probe of a denied command.
- Reviewer: Edit/Write are not denied outright (a deny cannot be re-allowed for `.herdr-review/`); only `Edit(.herdr-review/**)` is allowed, so other writes fall to ask. Headless (`-p`) that is a denial; in the real interactive pane it is a prompt a human can approve, and a permission mode or hook that auto-approves would let it through (untested). Bash can still write files; this is not a sandbox.
- Rank 3 prototyped (a nudge, not a guarantee): `roles/hooks/report-guard.sh` (`clear` on UserPromptSubmit, `mark` on PostToolUse/Bash, `check` on Stop) wired into `implementer.json` and `implementer-auto.json`. `mark` reads only `.tool_input.command` with jq (tool output never counts, so `cat` of a file that mentions `hc send` does not satisfy it) and requires `hc send` at the start of a line or after `;`, `&`, `|`, `(`. This is a text match on the command, so quoted text such as `echo "; hc send x"` can still mark, and `sudo hc send`, `FOO=1 hc send` or `if x; then hc send` do not (cost: one extra nudge). Without jq, or when the state dir is unusable, `check` allows instead of blocking. Marker and block counter live in `${TMPDIR:-/tmp}/herdr-report-guard/<HC_TERMINAL_ID>.{reported,blocks}`, outside the repo. No-op without `HC_TERMINAL_ID`; no transcript dependency; fail-open. Needs `stow herdr-core` for the `~/.config/...` path.
  Behaviour: `check` blocks (exit 2 + stderr reason) while no marker exists, at most 2 times per prompt, then allows (counter replaces the `stop_hook_active` guard; the cap is below Claude's own 8-continuation limit). A worker that ignores the reason twice still ends silently, so the coordinator must keep its `hc wait` check-ins. `clear` runs on every prompt, including each message the coordinator sends, so every turn (also a strict-mode wait or an ack after "approved") must end with an `hc send`, a one-line status is enough.
  Observed with `claude --settings <copy using abs paths> -p` (HC_TERMINAL_ID=test, scratch dir, TMPDIR scratch): no send: blocked, model continued, allowed after 2 blocks; `cat` of a file containing `hc send` wrote no marker (blocked twice); `echo hi && hc send <nonexistent>` exit 3 (PostToolUseFailure) wrote no marker; a successful `hc send` command string at the start or after `&&` writes the marker (direct script test with a synthetic payload, not a live send); peon-ping's global Stop hook ran alongside on each Stop (including blocked ones); without `HC_TERMINAL_ID` all hooks exit 0; a missing script is not blocked. A command that exits 0 but whose `hc send` errored is indistinguishable from success.
  Not verified: Claude's 8-continuation cap and `CLAUDE_CODE_STOP_HOOK_BLOCK_CAP` (never reached), JSON `decision: block` (exit 2 worked), interactive panes, a live successful `hc send` through the hook, shellcheck (not installed; `bash -n` only).
- Not done: reviewer-codex, permission-mode origin.

## Status (2026-12-06, branch feat/hcx-driver): driver CLI `hcx` (ranks 4, 6, 7, partly)

Built: `herdr-core/.config/herdr-core/bin/hcx` (Python 3.11+ stdlib), tests in `bin/tests/`, `hcx.example.toml`; `SKILL.md` calls it, with the prose procedure kept as the fallback. Needs `stow herdr-core` to appear at `~/.config/herdr-core/bin/hcx` (not run here).
Commands: `start`, `review`, `status [--json]`, `ledger`, `report-state`; `--dry-run` on every mutating one. State is JSON per task under `<git-common-dir>/herdr-coordinator/<list>/`, written by temp file + rename under a lock, driver-only. Per-repo config `<repo>/.herdr-coordinator.toml` (keys: base_branch, default_mode, gates, conventions, reviewer, max_workers, stuck_seconds).
Safety by construction: argv lists only (no shell), `git check-ref-format` on slug and branch (plus a name pattern), no push / kill / rm / worktree delete anywhere in the code (a test greps for it), `start` and `review` refuse when the calling terminal's own template is `implementer*`/`reviewer*` or its `herdr.role` label is worker/reviewer (so the driver does not reopen the `hc run` bypass of defect 4).

Verified (unit tests, `python3 -m unittest discover -s herdr-core/.config/herdr-core/bin/tests`, 47 tests, all against FAKE `hc`/`wt`/`herdr-app` executables on a temp PATH; real git on a temp repo):
- start: command order and argv, labels, template (`implementer-auto` for auto), untrusted text stays one argv element (injection test), cap REFUSED at exit 1 counting only live workers of this coordinator, bad slug/branch refused before any tool runs, gates/mode required or taken from config, `first_message.sent=false` reported (exit 2), `hc run` failure recorded as `failed` without deleting anything, caller guard, dry-run changes nothing (file tree compared).
- review: reviewer started with `herdr.role=reviewer` and the round label, worker round label bumped, later rounds message the live reviewer, refusal after round 3, `reviewer-codex` refused without `codex` on PATH, a finished reviewer terminal is never removed by the driver.
- status: each flag (`gone`, `blocked`, `done-no-report`, `stuck`, `needs-human`) and a configurable `stuck_seconds`; read-only (no files written, no hc mutation); both `status` shapes parsed. ledger: rendered from state, no temp files left. report-state: history, invalid state/slug rejected.
- Live, read-only, once, from the implementer terminal of this task: `hcx status --repo ~/dotfiles` printed `no tasks in list 'default'` and wrote nothing; `hcx start --dry-run --repo ~/dotfiles ...` printed the exact `wt`, `herdr-app`, `hc run` commands and, correctly, `REFUSED: t23 runs as implementer` (exit 1, because the caller was a worker) without changing anything. `hc get <missing>` was observed to exit 3 with a JSON error.

NOT verified (real end-to-end use against a live hc is not covered by any test):
- The real output shapes of `hc run --json` (only `first_message.sent` is documented; `address` is read if present) and `herdr-app do space.new` (the driver accepts string ids or `{id}` objects under `space` and `tab`; the skill only says `{space, tab, terminal}`). If these differ, `start` stops after the worktree exists and says so.
- Whether `hc label <t> herdr.round=N` overwrites an existing key (the docs say "adds labels"). `hc ls --json --label` filtering was checked read-only: `--label herdr.space=<this task's space>` returned exactly the two terminals in that space, t22 and t23, out of ten live, and `--label herdr.role=worker` returned none; the cap's two-label AND was not exercised live, and the fake implements the documented behaviour.
- Whether `wt switch --create --no-cd` ever prompts or runs hooks that need a terminal when called from the driver.
- A full start, wait, review, approve cycle with real agents; resume after a coordinator context reset (the state files exist for it, untested); that workers survive the coordinator exiting.
- Stuck detection is a heuristic: the newest of last recorded transition, `hc` `status_ms`, last commit time and review-file mtimes, compared with `stuck_seconds`. A worker legitimately thinking for longer than that is flagged; a worker that only streams output is not. The driver does not resume or restart a worker (rank 7's "resume once, then escalate" is not implemented; it flags, the coordinator decides).
- The cap counts live terminals labeled `herdr.role=worker` and `herdr.coordinator=<you>`. `hc ls` lists live terminals only, so exited ones are not counted; a live terminal whose agent is `done` still counts until the human removes or kills it.
- Test shapes: the fakes mirror the real `hc get`/`hc ls` entries (agent, where, name, parent, template, labels, `status`/`status_ms`) and herdr-style ids (`sp...`, `tb...`) as the review verified; still guessed: the `hc run --json` body beyond `first_message.sent` and `address`, and the exact `space.new` body.
- Concurrency: `start` holds a per-coordinator lock (in the system temp dir, so it spans repos and lists) from the cap check through `hc run`; tested with three concurrent starts and `max_workers = 1` against the fakes. `review` holds the list lock for the whole round and rolls the round back if a command fails. `report-state` transitions are free-form by design.
- State files that are unreadable or the wrong shape show as `corrupt-state` rows; config is read from the main checkout only and `base_branch`, `max_workers`, `stuck_seconds` are validated.
- Requires Python 3.11+ (`tomllib`); config is read only when the file exists.

The caller guard is a tripwire, not enforcement: it trusts `$HC_TERMINAL_ID`, so a worker that runs `HC_TERMINAL_ID=<coordinator address> hcx start ...` passes it (and prefix denies can be dodged through `sh -c`). The real fix is a follow-up outside this change's scope: deny `Bash(*hcx*)` in `roles/implementer*.json` and `roles/reviewer.json`.
Also: `hcx ledger` refuses to overwrite a `<list>.md` that does not start with its generated header (existing hand-kept ledgers are safe); `hcx start` refuses when a terminal named `w-<slug>` exists, because terminal names are global while slugs are per list; `hcx review` refuses when the worktree directory is gone.

Not done / follow-ups: rank 5 (report-as-file) beyond the `.herdr-review/report.md` check in `status`; rank 8 (task board); `hcx` does not read task sources; no `--on`/remote flags.
