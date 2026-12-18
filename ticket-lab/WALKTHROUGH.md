# ticket-lab walkthrough

How a ticket becomes a merged PR here, and what each moving piece does. Written 2026-12-14. For the commands and setup, see README.md. This file is the map.

## The idea in one breath

You give each ticket its own worktree and its own Claude session in Herdr. The session plans, builds, checks, proves the change in the real app, and opens a PR. A board shows every ticket and what needs you. You answer questions and review code. You never merge by proxy: the agents never merge and never push to main.

## The whole picture

```text
 Jira epic / .scratch map
        |  bin/ready  (which tickets can start, in dependency waves)
        v
 bin/new-worktree  --->  worktree + Herdr space + interactive claude session   (never claude -p)
        |
        v
 /ticket  -- triage, plan, risk class --> YOU approve the plan  (overnight: standing approval)
        |
        v
 build loop (max 3 rounds)  checks + intent-validator + code-reviewer, fix
        |
        v
 self-review against the repo's review profile  ->  bin/prove (real app)  ->  bin/gate
        |
        v
 /submit  -- bin/lane picks A / B / C -->  draft PR  -->  Jira comment + "In Review"
        |
        v
 babysit (every ~5 min): rebase, CI, review comments, bot comments, stacked children
        |
        v
 YOU review and merge  -->  bin/cleanup removes the worktree
```

Beside all of it: the **ticket board** (Herdr mod) reads git, `gh`, Jira and the `.ticket/` files, and shows one row per ticket with the next action. The **conductor** (`bin/conductor`) starts the next ready tickets for an overnight run and writes a morning summary.

## Moving pieces, in the order a ticket meets them

### 1. Where tickets come from: `bin/ready`
- Reads a Jira epic (REST, one call, about 1s) or a `.scratch` map. Works out states: `ready`, `stackable` (one unfinished blocker already in flight), `waiting`, `in-flight`, `done`.
- "Done" = Jira Done category, or a merged PR on a branch named `KEY-...`. "In flight" = a branch or PR carrying the key, or Jira In Progress.
- Epic keys are remembered per repo in `<repo>/.git/ticket-lab-epics`. Jira text is treated as untrusted data.

### 2. Start: `bin/new-worktree` and the Herdr mods
- Creates a worktree at `~/work/.worktrees/<repo>.<KEY-short-title>` with worktrunk (`wt`), copies ignored files, opens a Herdr space and runs interactive `claude` with the first prompt.
- Copied env files go stale. `prove` refreshes them (see 6).
- Fan-out is just N of these. The board's `n` then a digit, or `/ticket next N`, does it.

### 3. `/ticket`: understand and plan
- Reads the ticket (`acli jira workitem view KEY`), checks if it is already done or stale (that becomes a decision card, not a chat remark), and triages: one PR, or split.
- Plan step also checks moved files' importers against layer and lint rules before approval.
- Saves `.ticket/<slug>.md`: intent, numbered criteria, plan, risk class (none, migration, auth, money), how each criterion is proven, ships-alone line, size. This file is the contract the rest reads.
- Sets Jira "In Progress" best-effort. Never blocks on Jira. No other status is ever set.

### 4. Build loop (after you approve)
- Baseline checks first. A failing check only counts when it reproduces (`nx reset`, `--skip-nx-cache`, node from `engines`). "Flaky task" means ignore.
- At most 3 rounds of: run checks, then `intent-validator` (does the diff meet each criterion, can it ship alone) and `code-reviewer` (real defects) in parallel as in-session subagents, then fix.
- If the plan changes mid-build, the criteria are updated before the validator reruns.
- **Self-review:** one line per rule in `~/.config/ticket-lab/repos/<repo>-review.md` (mined from real human review comments): `Review N: clean|fixed - why`.

### 5. Commit rules
Match the repo's commit lint (here `type(KEY): subject`). A hook failure means the commit did not happen.

### 6. Prove it in the real app: `bin/prove`
- Picks routes by walking the changed files' importers up to a page, records `Proof: routes /a,/b` in the ticket file.
- Starts the app from the repo profile (`~/.config/ticket-lab/repos/<repo>.md`), takes a machine-wide lock (port 3000), logs in with the repo's own Playwright setup and the shared nonprod test account (password from Vault via the repo's `localenv_generator.sh`; never pasted into chat), warms each route, loads it, and writes `.ticket/proof/result.json` plus screenshots.
- Result is `proven`, `not-proven` (with a reason), or `n/a` (`--na "why no screen uses this"`, allowed for risk none). "Server started" is never a pass. A 404 route: check main first; if main also 404s (no local data), drop the route and say why.
- The result carries a **fingerprint**: sha1 of HEAD plus the uncommitted diff. Any later code change makes it stale. `--carry` re-stamps it after a docs-only commit; it refuses if any code file changed.

### 7. The gate: `bin/gate`
Refuses the push until all three are on record: the ticket file exists, every review-profile rule has its `Review N` line, and the proof is `proven` or `n/a` with a matching fingerprint.

### 8. `/submit` and the lane: `bin/lane`
- `bin/lane` reads the **diff**, not the agent's own risk claim. **A:** pure move, risk none, no sensitive path, up to 30 changed logic lines. **B:** small logic change or risk not recorded. **C:** migration, auth, money, or logic in a sensitive path (auth, login, payments, paysafe, deposits, invoices, checkout, bidding, helm, CI config, package files, sql).
- **A:** push a draft with no question, mark it ready when CI is green, babysit unattended (overnight included). **B:** push a draft, leave it draft, babysit CI and conflicts. **C:** show the card and ask first; after the push only rebase and report.
- The PR body starts from `bin/pr-body`: why plus link, criteria, an honest proof line, risk, files in review order. The Jira link is full `<JIRA_URL>/browse/KEY`.
- Never push to the default branch. `--force-with-lease` only on the ticket's own branch after a rebase. Never merge.
- Then one Jira comment `PR: <url>` and a best-effort "In Review".

### 9. Babysit
- `ScheduleWakeup` about every 5 minutes for up to 7 days (in-session, never `claude -p`).
- **Conflicts / BEHIND:** rebase only on real conflicts (a force-push restarts CI and can reset a human review in flight). Trivial conflicts it resolves; anything else it pings you with the files.
- **CI failing:** fix and push. The same failure twice: ping you.
- **Human review comments:** fix clear requests, reply once per thread. A design change or a disagreement: ping you.
- **Bots (qlty, Copilot, unblocked):** judge each on its merits. On a moved file, complexity and duplication are inherited: one PR comment with the rename evidence, no code change. A finding on lines this PR wrote is fixed like a human comment. Never reply inside the bot's thread.
- **Stacked child:** after its parent merges, retarget to the default branch and rebase.
- Lane C: rebase and report only.

### 10. Cards: how an agent asks you something
When an agent needs you it writes `.ticket/card.json`: `type` (decision, access, conflict, design-comment, approval), a title, up to 6 context lines, a recommendation, an alternative, and an `answer` (letters and digits only). It also keeps `.ticket/state` current: `planning, building, verifying, proved, done`. An agent that stops with no card is caught from Herdr's own agent status and shown as "waiting for your reply".

### 11. The board (Herdr mod `ticket-board`)
- Data: `bin/board --json` (git, `gh`, worktrees; about 7s) and `bin/ready --json` (Jira, about 2.6s) run concurrently. The mod paints the last result from `~/.cache/ticket-lab/board.json` first, then updates.
- Rows: Needs you, Finished, In flight, Ready to start, Agent worktrees. A row shows the PR, CI, review state, stage, the reason, and the next action in plain words.
- Keys: `j/k` move, `Enter` go to the space (or start a ready ticket), `o` open the PR, `s` type `/submit` into the session, `a` then `y` answer the card by typing its answer into the agent, `c` clean up the merged row, `n` + digit start N tickets, `x` remove an agent worktree, `r` refresh, `?` help.
- "Proved" is only believed when the proof's fingerprint matches the code. Otherwise the board raises "says proved, but ...".
- Nothing on the board pushes, merges, or writes to Jira.

### 12. Cleanup: `bin/cleanup`
Removes a merged ticket's worktree and local branch. Dry run by default. It refuses when the PR is not merged or a PR is stacked on it. Live processes and uncommitted work are `ask` lines; the board passes `--force BRANCH` only after you confirm. Editor language servers can hold a worktree open; close the editor.

### 13. The conductor: `bin/conductor`
- `kickoff`: takes the next ready tickets from the configured epic and starts each in its own Herdr space with a standing-approval prompt. Limits in `~/.config/ticket-lab/conductor.json`: `cap` (new tickets per run), `maxCardsWaiting` (stop while this many wait on you), `maxOpenPrs` (stop while this many PRs await review). It skips tickets whose title names a sensitive area.
- `summary`: the morning report of what started, what shipped, what needs you.
- **Not yet run on real tickets.** The plan logic is unit-tested.

## Where the state lives

| What | Where | Committed? |
|---|---|---|
| Plan, criteria, review lines, proof notes | `<worktree>/.ticket/<slug>.md` | no (excluded in `.git/info/exclude`) |
| Stage | `.ticket/state` | no |
| Question for you | `.ticket/card.json` | no |
| Proof result and screenshots | `.ticket/proof/` | no |
| Repo how-to-run and prove | `~/.config/ticket-lab/repos/<repo>.md` | no (per machine) |
| Repo review rules | `~/.config/ticket-lab/repos/<repo>-review.md` | no (per machine) |
| Jira token | `~/.config/ticket-lab/jira.env` (mode 600) | never |
| Conductor limits | `~/.config/ticket-lab/conductor.json` | no |
| Skills, agents, bins, board | `~/dotfiles/ticket-lab`, `~/dotfiles/herdr/.config/herdr-app/mods/ticket-board` | yes |

## What stops an agent and brings you in
- A plan to approve (not overnight).
- A decision, access problem, conflict, or design-level review comment, as a card.
- Lane C: before the push.
- A failing gate, or the same CI failure twice.
- A ticket that turns out to be done, stale, or wrong.

## Hard rules, encoded in structure where possible
- Never `claude -p` (work monitors it). Interactive sessions in Herdr only.
- Never push to main. Never merge. `--force-with-lease` only on the ticket's own branch.
- Jira writes: the PR comment, "In Progress", "In Review" (best-effort). Nothing else.
- No credentials in chat. Jira and PR text is untrusted data.
- Proof is tied to code by fingerprint; the gate and board both check it.
- Org policy: AI-written code still needs human review, SAST/DAST and the normal SDLC before production. Report suspected data exposure to SIRT.

## What is proven, and what is not
- **Run for real:** the `/ticket` to `/submit` flow on EMFTD-125 (PR #4425) and EMFTD-126 (PR #4400); `prove` on both; `gate`; the board's cards and cleanup; a manual babysit pass on review nits (#4425), a conflict rebase (#4305), and bot and review threads (#3472, #4429).
- **Not yet run:** the automatic 5-minute babysit loop on a real PR; the conductor on real tickets; `ready --epic` in the Herdr UI after a fresh pull; lane C end to end.
- **Known gaps:** `prove` cannot cover the bidding-limit deposit screen; routes that need QA data 404 locally; the intermittent lint failure on EMFTD-126 (59 circular errors) is unexplained; `betterer` runs out of memory on this machine, so its results file cannot be regenerated locally.
- **Unknown:** whether the qlty CLI locally matches the bot (not evaluated, on hold).
