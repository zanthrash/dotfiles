# ticket-lab

Helper agents for taking a ticket to a small, shippable PR, plus the tests that prove each one works. New here? Read [WALKTHROUGH.md](WALKTHROUGH.md) first: the whole flow and every moving piece.

- `agents/`: the helper agents (a Claude Code plugin). Today: `intent-validator`.
- `labs/<name>/`: one lab per subject. Hypothesis, eval cases, dated results. Run with `bin/lab <name>`; exits non-zero below threshold (checked 2026-12-07 with a deliberately failing case).
- `skills/ticket`, `skills/submit`: the `/ticket` and `/submit` skills (symlinked into `claude/.claude/skills`). `bin/submit-tools` backs `/submit` (last Jira key, safe branch rename, PR base). `bin/ready` computes the ready set for it (from a `.scratch` map, or a Jira epic with `--epic KEY`); `bin/new-worktree` creates worktrees (used by the Herdr worktree-creator mod and by fan-out).
- `bin/board`: read-only view of everything in flight across `~/work`, `~/play` and `~/spike` (override with `--roots` or `BOARD_ROOTS`). Rows group by Jira key (branch prefix, else PR-title prefix); `ticket-NN` is the unit. Computed live from git, `gh` and worktrees; `--no-pr` for offline. Tests: `python3 -I -m unittest discover -s board`.
- `bin/cleanup`: removes worktrees and local branches whose PR merged. Dry run by default; `--apply` to act; `--remote` also deletes the remote branch. Refuses outright when the PR is not merged or a PR is stacked on it. Live processes, uncommitted changes and unpushed/moved commits print as `ask` lines with details; `--apply --force BRANCH` (the board passes it after the person confirms) stops the processes, then removes the worktree and branch. A branch with no upstream is fine when its tip is the merged PR's final commit (GitHub has it). A skip for a live process names it (`claude pid 93184, nx pid 65378`); the board's `c` shows that reason when a worktree is still there after cleanup, instead of "try again".

## The flow (decided 2026-12-10)

`/ticket` plans and saves `.ticket/<slug>.md` → you approve → **build loop** (max 3 rounds: checks, `intent-validator` + `code-reviewer` in parallel, fix) → **prove it** in the real app → `/submit` auto-pushes a draft PR when all gates are green and risk is none or low (never to the default branch; ask first for migration, auth, money) → **babysit** (rebase, CI fixes, review comments, retarget stacked children) until merged. Pings you only for non-trivial conflicts, repeat CI failures, or design-level comments. Agents run as in-session subagents inside Herdr spaces, never `claude -p`. Jira: a `PR: <url>` comment, "In Progress" when the build starts and "In Review" at PR (exact names, skipped with one line if a board lacks them; never blocks). The PR body carries the full Jira link. Whenever an agent stops for you it writes a card (`.ticket/card.json`: type, title, recommend, alternative, answer); the board shows it under "Needs you", and `a` types the recommended answer into the agent after you confirm with `y`. `.ticket/state` (planning, building, verifying, proved) gives rows without a PR a finer stage. "proved" is only believed when `.ticket/proof/result.json` carries the fingerprint of the current code (`prove` writes it; `prove --na "<why>"` records a reasoned skip); otherwise the board raises "says proved, but ...". An agent that stops with no card is detected from Herdr's own agent status and shown as "waiting for your reply". Cards may carry `context` lines, shown in the `a` confirm.

Per-repo "how to run and prove" lives in `~/.config/ticket-lab/repos/<repo folder>.md` (per machine, not in git).

## Proof and review packet (Phase 1, built 2026-12-11)

- `bin/prove <worktree> --routes /a,/b [--expect /a=text]`: starts the app (profile `start:`), logs in through the repo's own Playwright login setup, loads each route, writes `.ticket/proof/result.json` (`proven` or `not-proven` with a reason), screenshots and logs. One proof run at a time per machine (port 3000 lock). `--preflight` lists what is missing, with the fix. `--carry` re-stamps a proof after a docs-only follow-up commit (refuses if any code file changed since). Screenshots stay local (QA data).
- `bin/pr-body <worktree> --base REF --link URL`: PR body from the ticket file, the proof result and the diff. Says "NOT PROVEN: reason" when it is.
- Tests: `node --test test/*.test.*`. First real run 2026-12-11 on EMFTD-126: PROVEN on `/myaccount/payment` (card form visible, logged in as the shared test account) and `/myaccount/deposits-and-payments/make-a-payment`. Found on the way: a worktree's copied `.env.qa.generated.local` goes stale (`LOCALIZATION_DOMAIN=uat` crashed the app), so preflight refreshes env files from the main checkout (profile `env_sync`); and the first request of a Next dev page compiles for minutes, so `prove` warms each route before Playwright. Needs `.env.local.qa` (`./localenv_generator.sh`) and `rbctl login --env nonprod`.

## Board speed (2026-12-11)

Measured on 58 worktrees in experience-marketplace plus 8 other repos: board 7.5s and ready 11.8s, one after the other, nothing shown until both finished (about 20s). Now: ready 2.6s (one `git for-each-ref --merged` replaces a `merge-base` process per branch), the board makes one cheap `gh pr list` per repo instead of one per worktree (`reviewDecision` and `statusCheckRollup` cost 4s and 11s+ for 200 PRs, so CI state is fetched only for the open PRs that have a worktree), the mod starts the ready sets while the board runs, paints the board when it arrives, and paints the last result from `~/.cache/ticket-lab/board.json` before any of it finishes.

## On a personal machine (no Jira)

1. Clone dotfiles to `~/dotfiles`, `stow claude`, run `ticket-lab/bin/doctor`. Jira, `acli` and the token file are optional.
2. Tickets: a `.scratch/<map>/issues/NN-name.md` map (or `bd` for local use; `ready` does not read `bd` yet). `/ticket ticket-10`, `/ticket next 3`.
3. Write `~/.config/ticket-lab/repos/<repo folder>.md` with the check and run commands.
4. `/submit skip` (no key, no branch rename, no comment). Everything else is the same.

## Jira epics (`ready --epic`)

For an engineering epic planned as many Jira tickets with "Blocks" links (example: EMFTD-116, 35 children), `ready` can run the same waves as a `.scratch` map. Decided 2026-12-09 after a grill session.

**Two Jira workflows this serves**
1. *Product ticket.* You triage it: one PR, or split into local tickets (`.scratch` or beads) whose PRs roll up to the one Jira key. Needs no epic: `/ticket PROJ-123`, `/submit same`.
2. *Engineering epic.* You plan many tickets, create the epic and children in Jira (a separate planning session, **not** this tool), and want to run them in dependency waves.

**Use**
```text
ready ~/work/experience-marketplace --epic EMFTD-116 --next 6      # table of what to start
ready <repo> --epic EMFTD-116 --json                               # rows carry `slug` (EMFTD-123-short-title)
/ticket next 3 --epic EMFTD-116                                    # fan out worktrees, one agent each
ready <repo> --epic done                                           # forget the remembered epics
```
- **Remembering:** the first successful `--epic KEY` saves the key in `<repo>/.git/ticket-lab-epics` (local, never committed, shared by all worktrees of that repo; several epics allowed, one per line). From then on plain `ready <repo>`, `/ticket next N` and the board use it. `--epic done` forgets them all. A repo with remembered epics ignores its `.scratch` map.
- **Board:** the epic's ready and stackable tickets appear under "Ready to start" like scratch ones; `Enter` starts one (branch `KEY-short-title`, `/ticket` reads the key from the branch). The Jira call runs on every 60s refresh (about a second). If Jira cannot be read (expired token, no access) the board shows the reason in its error line instead of dropping the rows.
- States are the same as for scratch: `ready`, `stackable` (one unfinished blocker already in flight; stack depth 2, at most 3 per parent), `waiting`, `in-flight`, `done`.
- **Graph:** the epic's children (`parent = KEY`) and their Jira "Blocks" links ("is blocked by"). Other link types are ignored.
- **Done** means the Jira status is in the Done category, or a PR on a branch named `KEY-...` has merged. The tool never changes a Jira status.
- **In flight** means a local branch or open PR whose name carries the key, or a Jira status of In Progress (even with no branch here: the work may be on another machine).
- **A blocker outside the epic** is never counted as done, so its ticket waits (the safe side).
- **Branches** are `KEY-short-title`. The key is in the branch from the start, so `/submit` skips the key question and titles the PR `KEY short sentence`. `/submit` then posts one comment `PR: <url>` on the Jira ticket after you approve (`acli jira workitem comment create --key KEY --body ...`). Nothing else is written to Jira.

**Setup (once per machine)**
1. Create a Jira API token (id.atlassian.com, Security, API tokens). `acli` logs in with OAuth, which cannot be used for REST calls, so this is a separate token.
2. Write `~/.config/ticket-lab/jira.env` with mode 600, outside git:
   ```sh
   umask 077; mkdir -p ~/.config/ticket-lab
   printf 'export JIRA_URL=https://<site>.atlassian.net\nexport JIRA_USERNAME=<your email>\nexport JIRA_API_TOKEN=<token>\n' > ~/.config/ticket-lab/jira.env
   ```
   Environment variables of the same names win over the file. `ready` refuses a file that group or others can read, and never prints the token. Never paste the token into a chat or a commit.
3. `bin/doctor` reports whether the file exists.

**Why a REST call and not `acli` or beads** (measured 2026-12-09)
- `acli jira workitem search` cannot return links (`issuelinks` is not an allowed field), so reading 35 tickets' links took 35 calls and about 80s. Too slow for a board that refreshes every 60s.
- One REST search (`/rest/api/3/search/jql`, fields `summary,status,issuelinks`) returns every child and its links in about 0.75s, and always shows what is in Jira now (others may edit links).
- Beads: `bd jira pull` imported the 36 tickets but **zero dependencies**, so `bd ready` listed blocked tickets as ready (EMFTD-152 among them). `bd ready` itself is fast (0.3s) and correct for a graph made inside beads. Beads stays the place for local graphs (flow 1 splits); whether `bd jira sync --push` can create a Jira epic with its links is **untested**.
- Cost: the token. Jira text is untrusted, as everywhere else in this lab.

**Not built / not verified**
- Nothing in the epic flow is run in the Herdr UI yet: the board code is unit-tested (`node --test`) and `ready` is checked live, but the popup/dock with an epic has not been looked at. After pulling, switch the layout away and back (`ctrl-shift-l`) to reload the mod.
- `/ticket next N --epic`, the key-from-branch rule in `/submit`, and the Jira comment are written into the skills but have **not** been run in a real Claude session.
- `ready` has run live on EMFTD-116 (about 7s end to end, mostly git and `gh`) and its parsing is unit-tested on Jira-shaped data; the REST paging is tested with a fake.

## Ticket board (Herdr)

The `ticket-board` Herdr mod shows `bin/board` and `bin/ready` in one list so nothing has to be run by hand: every worktree, its Herdr space and PR, most urgent first. Sections: Needs you (CI failing, changes requested), Finished (merged, approved), In flight, Ready to start (from `bin/ready`), and Agent worktrees. Worktrees made by an agent harness (`/.claude/worktrees/`, `/factory/worktrees/`) that have no PR sit in their own last section, out of the "need attention" count. Rows without a PR show commits ahead, uncommitted changes and the last commit subject.

- **Open it:** `cmd-shift-t` (popup), the palette entries "Ticket board" and "Ticket board (side panel)", or the docked block in the right panel of the `ranch` layout (`ticket-board-toggle` shows and hides it). The data refreshes every 60s and on `r`.
- **Keys (vim):** `j`/`k` move, `gg`/`G` ends, `ctrl-d`/`ctrl-u` half page, `h`/`l` repo filter, `Enter` go to the row's space (or open one; on a ready row, start the ticket), `o` open the PR, `s` type `/submit` into the row's space and send it (the skill stops for your approval before any push, PR or Jira write), `c` clean up the selected row's merged worktree (only that one; `bin/cleanup --branch`) (if an agent is still running in the row's space it warns, and a `y` closes the space first), `n` then `1`-`9` start the next N tickets, `x` remove an agent worktree, `r` refresh, `?` help, `q` close.
- **Safety:** nothing pushes, merges or writes to Jira. Anything that creates or removes a worktree shows what it will do and waits for `y`. `x` removes only the folder and keeps the branch; deleting the branch is a second prompt that needs an explicit `y` (`Enter` does not confirm). It refuses while the row's space is open or the worktree has uncommitted changes. Closing a space to clean up ends its agent, so that confirm also needs an explicit `y`.
- **Why agent worktrees pile up:** Claude Code removes a subagent worktree on its own only when it has no changes and no new commits, and its periodic sweep (`cleanupPeriodDays`, default 30) skips any worktree holding uncommitted or unpushed work. Worktrees with commits stay until you remove them, which is what `x` is for. The factory plugin's worktrees are not covered by that sweep.
- **Checked by hand:** the popup, docking, keyboard navigation and `Enter` on a row with a space (popup and docked panel, also by mouse), `Enter` on a ready row, `n` then a digit, `c` (including with a running agent) and `x`. **Not yet run in a real Claude session:** `s` after its fix (typing `/submit` and Enter into a scratch terminal works).
- **Files:** `herdr/.config/herdr-app/mods/ticket-board` (`logic.js` is pure and tested: `cd` there and `node --test`; fixtures are copies of a real run), `mods/ticket-board-toggle`, and `herdr-setup/ranch_layout.py` (adds the docked block to the `ranch` layout; run `herdr-setup/setup --rebuild` after changing it). After editing a mod that is docked, switch the layout away and back (`ctrl-shift-l`) to reload it.

## Setting up another machine

1. Clone dotfiles to `~/dotfiles` (the skills and the Herdr mod call `~/dotfiles/ticket-lab/bin/...`).
2. `cd ~/dotfiles && stow claude` links `/ticket`, `/submit` and the `intent-validator` agent into `~/.claude`.
3. Herdr mods (`worktree-creator`, `ticket-board`, `ticket-board-toggle`): `herdr-setup/setup` links them with the rest of the Herdr config (do not stow the whole herdr package). By hand: `ln -s ../../../dotfiles/herdr/.config/herdr-app/mods/worktree-creator ~/.config/herdr-app/mods/worktree-creator`.
4. `ticket-lab/bin/doctor` checks the rest and prints a fix for anything missing. Needed: git, python3, node, `wt` (`brew install worktrunk`). Optional: `gh`, `acli`, `bd`, `herdr-app`, and the Jira token file for `ready --epic` (see "Jira epics").
5. Optional per-machine file `~/.config/herdr-app/worktree-creator.json` (not in dotfiles): `{"roots": ["~/work", "~/play"], "node": "/path/to/node"}`. Without it the roots are `~/work`, `~/play`, `~/spike`, and node is found in the usual Homebrew and fnm places.
