# Attention board

One list of everything that needs you: GitHub, Jira, Slack, Confluence, Datadog, plus PR reviews that
Claude already drafted for you to finish. It lives in TUIOS (`leader m`), runs on its own all day, and
also works as a one-off command or skill.

## Use it
- **`leader m`**: the `board` session (made on first use, always on). **Dock pill** `● 7` = 7 items; red
  = something urgent. Click the pill = the board.
- Board keys (no typing to search; the list is short):

  | Key | Does |
  |---|---|
  | `o` / Enter | open the item: Slack in the app **at the message** (inside its thread for replies), the rest in the browser |
  | `O` | the PR's **Files changed** tab, where you finish a drafted review |
  | `t` | continue the review in a normal Claude window (the gh-dash `E` launcher; needs a local clone) |
  | `d` | done: hide it for good |
  | `z` | snooze until 8:00 tomorrow |
  | `r` | refresh now (fast part right away, Slack/Confluence/Datadog in ~1.5 min) |
  | `j` `k` | move · `q` redraws |
  The bottom pane shows the item and, for a drafted review, Claude's report.
- **One-off:** `~/.config/attention/attention --once` in any terminal (fast part only, no tokens), or
  `/attention` in a Claude session (summarises the same output).
- **Mac pop-up**, one per poll, only for urgent things: Datadog alerts, DMs, direct @mentions, a review draft
  ready. No phone push.

## What shows up
| Tag | What | Gone when |
|---|---|---|
| `gh` `· needs review` | PRs that asked **you** for review, plus PR links someone sent you on Slack | you submit the review |
| `gh` `✎ finalize` | Claude saved a **pending** review: edit, pick Approve / Request changes, Submit | you submit it |
| `gh` `▲ too big to auto` | over 800 changed lines: review it yourself | you submit |
| `gh` `@` / `↩` | @mentions; replies on your PRs and threads (bots skipped) | read on GitHub |
| `gh` `CI failing` | your open PRs with failing checks | checks pass |
| `gh` `team queue (N)` | review requests and @mentions for your team, one collapsed line | the team handles them |
| `slack` `@` / `✉` | direct and group @mentions · DMs where the last message isn't yours | `d` · you reply |
| `jira` `@` / `✱` | issues that mention you · your issues someone else changed (last 2 days) | issue done |
| `conf` | Confluence pages that mention you (last 7 days) | 7 days |
| `dd` | prod monitors alerting/warning for your team; new Error Tracking issues for your services and the web app; a new deploy version with an error jump (>1 % and 1.5× the old version); web RUM (LCP p75, INP p75, share of views with errors) 20 % worse than the same day last week | the alert clears |

Anything also goes away with `d`, `z` (until tomorrow) or after 7 days.

## How it runs
- **launchd** runs `attention poll --cron` every 10 min, weekdays 8:00–18:00 (`attention install` writes and
  loads `~/Library/LaunchAgents/com.zanthrash.attention.plist`).
- **Fast part, every 10 min, no tokens:** `gh` (one GraphQL query + unread notifications) and `acli` (JQL).
- **Slow part, every 30 min, ~3–4 ¢:** one fresh `claude -p --model haiku` run for Slack, Confluence and
  Datadog (they have no usable CLI: `slk` can't search, `acli` can't search Confluence, no Datadog keys).
  Safety and cost:
  - no session is kept (`--no-session-persistence`), so context never builds up between runs;
  - `--tools ToolSearch` keeps the hundreds of MCP tool schemas out of the prompt (without it a run cost 35 ¢);
  - only read tools are allowed, the run is capped at 25 ¢ and returns JSON that must match a schema;
  - Slack mentions are fetched only since the last run.
  It costs roughly 70 ¢ a day.
- **Auto-review:** a new review request under 800 lines (and not empty) starts
  `claude -p "/pr-review N" --model opus` in the background, in a throwaway checkout when the repo is cloned
  under `~/work` (otherwise it reads files through `gh`).
  - It saves a **pending** review and never submits.
  - It allows `gh`/`git`/read commands but blocks `git push` and `gh pr merge|review|close|comment`.
  - Cap: 5 a day. A PR is reviewed again only when it gets a new commit.
  - Cost is about 50–70 ¢ each, capped at $3.
  - Drafts are AI output: read every comment before you submit.
- The board and pill refresh themselves when a poll finishes (fzf `--listen` socket, `tuios refresh-dock`).

## Setup (once)
1. `cd ~/dotfiles && stow attention`.
2. `cp ~/.config/attention/local.example.toml ~/.config/attention/local.toml` and fill it in: Jira site, Slack
   group handles, Datadog services, monitor query, RUM app id. It's git-ignored: employer names stay out of this repo.
3. In a terminal `claude`, `/mcp` → authorize **claude.ai Slack** (the Slack plugin doesn't load in `claude -p`).
   Atlassian and Datadog connectors were already signed in.
4. `~/.config/attention/attention install`.

## Files
- `attention/.config/attention/attention`: the script (`poll`, `--once`, `board`, `list`, `count`, `show`, `open`,
  `done`, `snooze`, `takeover`, `review`, `install`). The Haiku prompt and its JSON schema are inside it.
- `attention/.config/attention/local.example.toml` → `local.toml` (git-ignored).
- `tuios/.config/tuios/scripts/board` (`leader m`, pill click); `[dock.custom.attention]` in the TUIOS config.
- `~/.claude/skills/attention/SKILL.md`: `/attention` (not in dotfiles, like the other skills).
- Cache and state: `~/.cache/attention/`. That's `gh.json`, `jira.json` and `slow.json` (items), `state.json`
  (done/snoozed), `seen.json` (first seen), `reviews/` (review status + Claude's report), and `log`
  (each slow run's cost, failures).
  These hold work content (Slack, Jira, Confluence). Keep them on this machine.

## Troubleshooting
- Item `Slack/Confluence/Datadog fetch failed`: see `~/.cache/attention/log`; the raw last run is `slow.out.json`.
  Usual cause: a connector signed out (`/mcp` in a terminal `claude`).
- `✗ review failed`: no pending review appeared; Claude's report is in the preview (`reviews/*.md`).
- `o` on Slack only opens the browser: the app link needs the workspace id, read from the Slack app's
  `storage/root-state.json` by domain; set `slack_team = "E…"` in `local.toml` to override.
- Nothing updates: `launchctl print gui/$(id -u)/com.zanthrash.attention`, and `~/.cache/attention/launchd.err`.
- Turn it off: `launchctl bootout gui/$(id -u)/com.zanthrash.attention`.
