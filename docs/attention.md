# Attention board

One list of everything that needs you: GitHub, Jira, Slack and Datadog. It lives in TUIOS (`leader m`).
GitHub and Jira update on their own all day for free; Slack and Datadog are fetched only when you look
(Claude costs tokens, so nothing runs in the background). Also works as a one-off command or skill.

## Use it
- **`leader m`**: the `board` session (made on first use, always on). **Dock pill** `● 7` = 7 items; red
  = something urgent. Click the pill = the board. `● 7 · slack 2h` = the Slack/Datadog items are 2 hours old.
- **`leader m` or a pill click also fetches Slack and Datadog** when no fetch was tried in the last 30 min.
  The board shows at once; new items appear about 20 s later.
- Board keys (no typing to search; the list is short):

  | Key | Does |
  |---|---|
  | `o` / Enter | open the item: Slack in the app **at the message** (inside its thread for replies), the rest in the browser |
  | `O` | the PR's **Files changed** tab |
  | `t` | review the PR: `/pr-review` in a normal Claude window (the gh-dash `E` launcher; needs a local clone) |
  | `d` | done: hide it for good |
  | `z` | snooze until 8:00 tomorrow |
  | `r` | refresh everything now, even if fetched recently (GitHub/Jira right away, Slack/Datadog in ~20 s) |
  | `j` `k` | move · `q` redraws |
  The bottom pane shows the item (and Claude's report for reviews drafted before Nov 30).
- **One-off:** `~/.config/attention/attention --once` in any terminal (fast part only, no tokens), or
  `/attention` in a Claude session (summarises the same output).
- **Mac pop-up**, one per poll, only for urgent GitHub/Jira things (GitHub @mentions). Slack and Datadog
  send their own notifications. No phone push.

## What shows up
| Tag | What | Gone when |
|---|---|---|
| `gh` `· needs review` | PRs that asked **you** for review, plus PR links someone sent you on Slack; `t` reviews it | you submit the review |
| `gh` `✎ finalize` | an old auto-drafted **pending** review (auto-review was removed Nov 30): edit, Submit | you submit it |
| `gh` `@` / `↩` | @mentions; replies on your PRs and threads (bots skipped) | read on GitHub |
| `gh` `CI failing` | your open PRs with failing checks | checks pass |
| `gh` `team queue (N)` | review requests and @mentions for your team, one collapsed line | the team handles them |
| `slack` `@` / `✉` | direct and group @mentions · DMs where the last message isn't yours | `d` · you reply |
| `jira` `@` / `✱` | issues that mention you · your issues someone else changed (last 2 days) | issue done |
| `dd` | prod monitors alerting/warning for your team; new Error Tracking issues for your services and the web app; a new deploy version with an error jump (>1 % and 1.5× the old version); web RUM (LCP p75, INP p75, share of views with errors) 20 % worse than the same day last week | the alert clears |

Anything also goes away with `d`, `z` (until tomorrow) or after 7 days.

## How it runs
- **launchd** runs `attention poll --cron` every 10 min, weekdays 8:00–18:00, **fast part only**
  (`attention install` writes and loads `~/Library/LaunchAgents/com.zanthrash.attention.plist`).
- **Fast part, every 10 min, no tokens:** `gh` (one GraphQL query + unread notifications) and `acli` (JQL).
- **Slow part, on demand, ~1.5 ¢ a run:** one fresh `claude -p --model haiku` run for Slack and Datadog
  (no usable CLI: `slk` can't search, no Datadog keys). It runs from `attention ensure` (leader m, pill click;
  skipped if a fetch was **tried** in the last 30 min, so a failing one doesn't repeat) or `r` (always).
  Before Nov 30 it ran every 30 min (~$12 in a month).
  Safety and cost:
  - no session is kept (`--no-session-persistence`), so context never builds up between runs;
  - `--tools ToolSearch` keeps the hundreds of MCP tool schemas out of the prompt (without it a run cost 35 ¢);
  - only read tools are allowed, the run is capped at 25 ¢ and returns JSON that must match a schema;
  - Slack mentions are fetched only since the last run.
- **No auto-review** (removed Nov 30: 51 background Opus reviews had cost $41 in a month). Press `t` on a PR
  to review it when you choose to.
- The board and pill refresh themselves when a poll finishes (fzf `--listen` socket, `tuios refresh-dock`).

## Setup (once)
1. `cd ~/dotfiles && stow attention`.
2. `cp ~/.config/attention/local.example.toml ~/.config/attention/local.toml` and fill it in: Jira site, Slack
   group handles, Datadog services, monitor query, RUM app id. It's git-ignored: employer names stay out of this repo.
3. In a terminal `claude`, `/mcp` → authorize **claude.ai Slack** (the Slack plugin doesn't load in `claude -p`).
   The Datadog connector was already signed in.
4. `~/.config/attention/attention install`.

## Files
- `attention/.config/attention/attention`: the script (`poll`, `ensure`, `--once`, `board`, `list`, `count`, `show`,
  `open`, `done`, `snooze`, `takeover`, `install`). The Haiku prompt and its JSON schema are inside it.
- `attention/.config/attention/local.example.toml` → `local.toml` (git-ignored).
- `tuios/.config/tuios/scripts/board` (`leader m`, pill click); `[dock.custom.attention]` in the TUIOS config.
- `~/.claude/skills/attention/SKILL.md`: `/attention` (not in dotfiles, like the other skills).
- Cache and state: `~/.cache/attention/`. That's `gh.json`, `jira.json` and `slow.json` (items), `state.json`
  (done/snoozed), `seen.json` (first seen), `reviews/` (old auto-review drafts), and `log`
  (each slow run's cost, failures), `slow.last` (last good fetch), `slow.tried` (last attempt).
  These hold work content (Slack, Jira, Datadog). Keep them on this machine.

## Troubleshooting
- Item `Slack/Datadog fetch failed`: see `~/.cache/attention/log`; the raw last run is `slow.out.json`.
  Usual cause: a connector signed out (`/mcp` in a terminal `claude`).
- `o` on Slack only opens the browser: the app link needs the workspace id, read from the Slack app's
  `storage/root-state.json` by domain; set `slack_team = "E…"` in `local.toml` to override.
- Nothing updates: `launchctl print gui/$(id -u)/com.zanthrash.attention`, and `~/.cache/attention/launchd.err`.
- Turn it off: `launchctl bootout gui/$(id -u)/com.zanthrash.attention`.
