# Babysitter, native on the board (design, agreed 2026-12-16)

Goal: answer AND address review comments from the board row. No github.com copy/paste.

## Rules
- Board may post replies and push fixes, only after the user approves each (y + confirm). Work gh account. Never on its own.
- Fix + reply ship together: push first, then post reply linking the commit. Push fails -> nothing posted.
- Push-back reply (opinion/question/stale/environmental) can post alone.
- True miss with no ready fix: reply is LOCKED, thread shows "needs fix".
- Agent-generated comments under a person's login = human gate.
- Several fixes on one PR: one commit per thread, one push, then replies.
- All lanes get proposed fixes (user approves all). Lane changes nothing now.
- Fix shown only after first-submit gates pass (checks, intent validator, bin/gate). Fail -> "fix failed" + hand to agent space.
- No auto re-request review. Never resolve threads, never merge, never force (fast-forward push only).

## Surfaces
- Threads live in the PR row's review stage panel: needs fix / fix ready / drafted / answered.
- Morning view loses the babysitter section; story.json goes away.
- One key per row: Enter does the row's top need (reply, fix, nudge). d, y, stuck panel fold into row state; fastest-reviewer names go into the nudge text.
- Approve panel (Enter on a thread): comment, reply, diff. y send, e edit reply, n skip, a hand to agent space.
- Nudge = copy for Slack (d), not a PR comment. Text has the PR link and no names; the board shows who to send it to (fastest person asked, else first asked, else fastest reviewer).
- "Today's actions" panel folded into rows: amber "waiting Xd" pill on the row, WAITING TOO LONG panel in the right pane.

## Plumbing
- bin/board --json attaches threads (drafts + fixes) to each PR row. Mod renders only.
- "Draft now" key: opens/reuses a `babysit` pane in the PR's space, starts Claude, types /babysit <PR>.
- Sweeper = board timer (5 min): types /babysit into a PR's pane only when the PR changed. Replaces "one sweeper session".
- Fix worktree: one per PR max, ~/.cache/ticket-lab/fix/<PR>, detached at branch tip, full checkout, node_modules linked from PR worktree if lockfile matches. Deleted after push/skip/stale; bin/cleanup removes any >24h; board shows count+GB only when >0.
- Branch moved since fix -> fix stale, redo.
- x cleanup on merged PR also closes the babysit pane.
- Action log: one line per post/push (PR, thread, act, commit). Feeds answered-detection and babysit_actions metric.
- Pings (one per PR per reason): new thing to approve, CI fail not fixed, fix failed gates, stuck 3 days, ready to merge.

## Final version (no mock key)
- Threads load with the board on their own; no M key.
- While a row's threads are still loading, its review metro bubble pulses (subtle). No spinner, no text.

## One-shot (agreed 2026-12-17, replaces per-item y for /babysit)
- `b` starts `/babysit <PR>` in the PR's babysit tab: one loop like /steward, every ~5 min until merged. Conflicts, CI, threads.
- Posts and pushes on its own only in lane A/B with every /submit gate green. Lane C, gate fail, design/opinion push-back, hard conflict, unsure -> board card, stop.
- Auto push-back only for stale (RAN proof), question, environmental. Opinion -> card.
- CI logs: `bin/ci-log` with CIRCLECI_TOKEN env (never ~/.circleci/cli.yml); no token -> reproduce locally.
- Conflicts: merge origin/<base> into the branch (trivial only, never for BEHIND), plain push. No rebase, no force: auto mode blocks force push.
- Fixes in the PR's own worktree (must be clean). No ~/.cache fix worktree, no sweeper timer.
- `bin/reply --commit <sha>` unlocks a true miss only when the sha is on GitHub; adds the commit link.
- First runs are `dry` (one pass, nothing pushed or posted) until the user says go.

## Order
1. Throwaway mock in the mod (fake data: 1 PR, 3 threads, approve panel, keys). User eyeballs in Herdr.
2. Real build after mock feedback.
