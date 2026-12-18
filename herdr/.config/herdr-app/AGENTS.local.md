# Notes on this Herdr setup (for agents)

Owner's own notes; Herdr never writes this file. Stowed from `~/dotfiles/herdr/` (keys.json, settings.json,
mods/nvim-panel, mods/nav-* are also stowed from there). Edit files in `~/dotfiles`, not the symlink targets.

## Workflow

- ~12 work repos, 1-6 git worktrees each (up to ~70 live). Mostly Claude Code; Codex for personal work (not installed yet).
- Came from tmux/sesh: unit of work = one worktree. In Herdr: **one space per worktree**.
- Worktrees are made by **worktrunk** (`wt`, config `~/dotfiles/worktrunk`), at `~/work/.worktrees/<repo>.<branch>`,
  with `copy-ignored` (env files, node_modules via APFS reflink). Do NOT use Herdr's New worktree dialog or raw
  `git worktree add`: they use `~/.herdr/worktrees/<repo>/<branch>` and skip that step. Herdr's Open/Remove worktree
  read git's list, so they still see wt-made worktrees. Fish helper: `work new|open|done` (`~/dotfiles/fish`).
- Goal of every change: ready for review with high confidence, nothing breaking, no blocking review comments.
  Adversarial review happens BEFORE commit/push; the implementer addresses or pushes back with evidence.
- Autonomy varies: work repos = more oversight; personal repos can be near-autonomous.
- Task sources: GitHub issues/PRs, Jira/Linear tickets, PRD/plan docs, beads (`bd`) or markdown tasks, ad hoc.
- Plan to move agents to remote machines later: keep `--on` / `--machine` in commands, read remote files via `hc file`.

## Coordinator pattern

- Skill: `~/.claude/skills/herdr-coordinator`. One coordinator per task list; never a global one.
- Templates (stowed from `~/dotfiles/herdr-core`): `implementer`, `implementer-auto`, `implementer-opus`, `reviewer`, `reviewer-codex`,
  in `~/.config/herdr-core/templates`. Modes: strict | normal | auto.
- Observed (2026-12-05): `hc run --bg --outlive-parent --label herdr.space=<id> --label herdr.tab=<id> <template> "task"`
  puts the worker in that space as a pane with the caller as parent and `die_with_parent: false`. Also observed end to end in a trusted folder: task delivery,
  the worker's `hc send` report, and `hc wait --children any` returning on it. NOT yet observed: survival after the caller exits.
  A worker started without the labels lives under the parent's tab with no pane.
- A brand-new worktree path triggers Claude Code's folder-trust prompt, which blocks the first message
  (`first_message.sent: false`). Humans answer it; agents must not.
- Review findings go in `<worktree>/.herdr-review/` (git-excluded via the repo's shared `info/exclude`; also excluded from wt copy-ignored).
- `codex` must run as `codex --no-daemon` (the reviewer-codex template does).

## Keys (see keys.json)

`cmd-]` / `cmd-[` next/prev agent, `ctrl-1..9` spaces, `cmd-1..9` tabs, `ctrl-hjkl` pane nav (seamless with nvim),
`cmd-g` nav mode, `cmd-e` nvim panel, `cmd-p` picker, `cmd-shift-p` palette.

## ranch layout (agent views, adapted from herdr-ranch ideas)

Staged as its own layout; `main` is untouched. Switch with `cmd-shift-l`; `ctrl-alt-shift-escape` resets.

- Sidebar (layout `ranch`, mod `sheet-side-ranch`): chips All / Working / Needs you / Done / Idle with counts; the Idle chip lists
  longest-waiting first. Per-agent context size in tokens with a green/amber/red dot (`ctx.js`: amber 150k, red 300k, **the only place the limits live**).
  The dot and count color are the only cue (a "reset?" label was tried and removed as clutter).
- Board, `cmd-shift-b` (mod `board-ranch`): agents as cards in columns by state, repo chips, click jumps to the pane. Jump-only.
- Pull requests, `cmd-shift-g`: now mods `pr-hub` + `pr-hub-go` (own code, see "pr-hub" below). herdr-ranch's `pr-panel` and `pr-diff` were removed 2026-12-07.
- Inspector, `cmd-shift-i` (mod `agent-inspector`, from herdr-ranch, Apache-2.0, see its `NOTICE.md`): block `inspector` in the `ranch` layout's `panel-body`
  stack (the Files/Changes header has no button for it; `cmd-shift-i`, bound in `layout:ranch`, runs mod `inspector-toggle`: select + show, or hide if already showing). Display only, focused agent only, polls only while shown.
  Context = tokens + zone read from `ranch.zone` (no limits here). No statusline hook, no window/percent, no session cost ("Recent cost" is estimated from
  hardcoded, unverified prices). Redaction is one best-effort `redact.py`; memory files open externally only (home folder). Writes redacted summaries
  to `~/.cache/herdr-agent-inspector/` (0700). Full reparse per change (no pickle). Python runs as plain `python3` (sibling imports need it; not `-I`).
- Keep-warm (opt-in, per agent): click the Inspector's Cache tile (off, 1 h, 2 h, 4 h; each ping buys one cache lifetime, max 12 pings). Engine is
  `sheet-side-ranch/warm.js` (shared key `ranch.warm`), so it runs with the Inspector closed and the window hidden. This is the ONE thing in the ranch
  setup that messages an agent: `hc send` of a fixed "reply ok" line, only to an agent that is done/idle (re-checked with `hc get`), not focused, not red,
  not already expired, in the last 5 min (1 h cache) or last minute (5 min cache), 90 s apart. NOT yet seen sending a ping end to end. Cache expiry
  comes from the transcript tail (`ranch.cache`: address -> {until, ttl}). The sidebar row shows a small "warm" marker while it is on. The Inspector is in the command palette as "Agent inspector (show / hide)" (palette entry on `inspector-toggle`).
- Shared state: `sheet-side-ranch` writes `ranch.ctx` (address -> tokens) and `ranch.zone` (address -> green|amber|red) with
  `setShared`; the board reads both and holds no limits. The poller reads a 256 KB transcript tail first, 3 MB only if needed. The sessionId is re-read from `~/.claude/sessions/<pid>.json` every poll (only the claude pid is cached): `/clear` and `/resume` change it under the same pid. A new session with no usage record yet shows no count.
- Decisions: Herdr gives no "waiting for you" signal, so idle agents are not guessed at (a text heuristic was tried and removed).
  Zones are absolute token counts, not % of a window: the window is not in the transcript or session file, and an assumed
  window makes 1M sessions cry wolf. 150k/300k are PROVISIONAL (this machine: median session peak 64k, p90 209k; 10 of 80
  sessions in 14 days passed 200k, 2 passed 400k), not research on where quality drops. Tune in `ctx.js`, then re-make the patch. Skipped from herdr-ranch: usage-bar, accounts,
  team-launch, requesters, command bar, installer.

Gotcha: edits to the symlinked mods (`agent-inspector`, `board-ranch`, `pr-*`, `inspector-toggle`) are NOT picked up live by an already-mounted block
(`herdr-app check` passes either way). Switch layout away and back (`cmd-shift-l` twice) to remount; edits to the real folder `sheet-side-ranch` do reload.

Tracked here: `mods/board-ranch`, `mods/pr-hub`, `mods/pr-hub-go`, `mods/agent-inspector`, `mods/inspector-toggle`, `mods/worktree-creator`, `keys.json`, `settings.json`. NOT tracked
(Herdr's redistribution terms are unestablished): the clones of Herdr's own files (`layouts/ranch.json`, `mods/sheet-side-ranch`, `mods/sheet-pane-zoom`).
Syncing between machines (work + personal): `herdr-setup/sync`, `herdr-setup/sync push`, see `~/dotfiles/docs/herdr-sync.md`.
They are rebuilt from small patches by one idempotent script, **`~/dotfiles/herdr-setup/setup`** (`--check` only reports). It links this package's files and mods
into `~/.config/herdr-app` (we do NOT `stow herdr`: stow would fold the whole app folder into the repo), copies + patches the two mods
(`herdr-setup/patches/*.patch`), and builds `ranch.json` from `main.json` with `herdr-setup/ranch_layout.py` (renames the two mods, adds the inspector block).
The patches were made against Herdr 0.1.20; after an app update a patch may stop applying: the script says so and removes the half-made copy.
To change a cloned mod: edit it live, then re-make its patch (`cp -R` the shipped mod to a scratch dir `a`, the live copy to `b`, `diff -ruN a b > herdr-setup/patches/<mod>.patch`).

## Zoom navigation (2026-12-06)

`ctrl-h/j/k/l` (mods `nav-left/down/up/right`): when the focused pane is zoomed, they walk the tab's panes as one line
(h/k = previous, j/l = next, no wrap) with `pane.focus`, which keeps the zoom. Unzoomed they use `pane.go`; in nvim they
forward the key as before. Native `pane.go`/`pane.focus` keep zoom (tested); the old unzoom-move-rezoom hack was janky and is gone.
`cmd-alt-arrows` and nav mode (`cmd-g`) hjkl still use plain `pane.go` (geometric, also keep zoom).
Order = `panes()` order for the tab (assumed to follow the split tree; unverified on L-shaped layouts).

Indicator: the zoom chip in the pane header reads `Zoomed · 2 of 4  ◀  ▶`. This is `mods/sheet-pane-zoom`, NOT tracked
(a patched clone of Herdr's `sheet-pane`: `herdr-setup/patches/sheet-pane-zoom.patch`, built by `herdr-setup/setup`).

## Third-party mods

herdr-ranch (allen-hsu, Apache-2.0): installed only `agent-inspector` (patched, staged above); `pr-panel` + `pr-diff` were removed. Audited and skipped: `usage-bar`, `accounts`,
`space-folders`, the installer, `agent-team`. Not audited: `git-graph`,
`agent-toast`, `agent-restore`, `worktrees`. See `~/dotfiles/docs/herdr-coordinator.md` and `~/dotfiles/docs/herdr-ranch-audit.md`. Read source before installing anything that execs.

## revive (2026-12-07)

`cmd-shift-r` opens mod `revive` (dmazlum/herdr-revive v0.14.4, MIT): resume agents lost to restart/reboot, fork a live session.
Installed as a real folder `~/.config/herdr-app/mods/revive` (NOT tracked; re-copy `mods/revive` from the repo). Audited: one
public GitHub release check (`api.github.com`), runs `node revive.mjs`, reads agents' session dirs. Nothing is written to agent
configs until **Install** is clicked in the dialog (then it edits `~/.claude/settings.json` hooks, other agents' hook files and the
zsh/bash rc). Not yet clicked. `revive.mjs uninstall` reverts.

## pr-hub (2026-12-07, replaced pr-panel/pr-diff on `cmd-shift-g`)

Own mod `mods/pr-hub` (tracked), tabs: **Needs you** (review requested + PRs I reviewed that got new commits; count badge) | Reviewed | My PRs |
Involved | Search (appears on Enter in the box). Fixed-column two-line rows, type 20/16/14 px (`T` and `COL` at the top of `main.js`), Approved = solid
green chip + green tint on every tab, one row always selected and only it shows actions (Review primary; on my own PRs Worktree is primary, no
Review). "New commits" never shows on my own PRs. Keys: j/k, h/l or 1-4 tabs, e o t, r, w, /, Esc, `s` cycle sort / `g` cycle group (per tab, saved in localStorage `view`; Search uses Involved's; logic in `sort.js`, test `node test-sort.mjs`). Work | Personal toggle (`w`); accounts, scope and clone roots
are the `ACCOUNTS` array at the top of `data.js`. Each query runs as that login: `asAcct` puts `gh auth token --user <login>` in
GH_TOKEN for that one process, and fails (exit 3) if the login is missing instead of falling back. One GraphQL call per account load.
Badge "New commits since your review" = `viewerLatestReview.commit.oid != headRefOid`. Search: typing filters; Enter = live
`gh search` over the account's scope, any state. Row buttons: Review / Open / Worktree (`wt switch --no-cd`, same-repo PRs only).
Review runs `mods/pr-hub/pr-review <repo> <n> <login>`: throwaway detached checkout + `claude --model opus "/pr-review n"` in tab `#n` of
space `reviews`; exiting Claude deletes the checkout and closes the tab, a nohup watcher deletes it if the tab is closed by hand.
Not cloned: button says Clone… (folder picker, `gh repo clone`, path remembered in localStorage). Real review tried on #4302 (work account):
Claude ran with no trust prompt, drafted, `/exit` closed the tab and deleted the checkout. NB `/pr-review` adds its comments to an existing pending
review of yours on that PR (it did: 2 comments added to the draft on #4302).
`mods/pr-hub/pr-sweep` (run by pr-hub at mount; test: `test-sweep.sh`) removes only clean, detached, unlocked `<repo>.pr-<n>` checkouts that no process
is using. The 6 `experience-marketplace.pr-*` dirs in `~/work/.worktrees` are NOT ours: 5 are locked by Supacode, 1 (4230) is in use; it keeps them.
`cmd-shift-g` runs `mods/pr-hub-go`: jumps to tab `PRs` (mod pr-hub, first tab) in space `reviews`, making either if missing; the `#n`
review tabs live in the same space. Plain `mod.open:pr-hub` (palette: "Pull requests (PR hub)") still opens it as a dialog. As a tab the hub
takes the keyboard on show and on the `focus` command (`pane.go`). `herdr-app do pr-hub.key:<name>` (j k w / escape r o e t enter) runs the
key handler on the shown copy: how the keys were tested, because osascript is denied keystrokes (Accessibility not granted to the terminal app).
Verified that way: j/k, w both ways, `/` focus, j ignored while the box is focused, Esc back to the list. NOT verified: typing + Enter in the box,
r/o/e/t from the keys, and real key events into the mod (on_key_down).
Live copy is a symlink `~/.config/herdr-app/mods/pr-hub` into the main checkout (`herdr-setup/setup` makes it). A mounted block shows old code until remounted (`cmd-shift-l` twice).
Redesign (tabs, columns, loud Approved) was once lost: left on a worktree branch, then main was rebased. Merge worktree branches before deleting/rebasing.

## Recent group + agent-back (2026-12-10)

Problem: moving between agents in many spaces, the one you just left sank into the Idle list (idle sorts by last status change).
Sidebar Agents list (priority sort only) now has a **Recent** group under Pinned: the last 5 agents you focused, in a fixed order
(oldest agent first, so rows never jump and `cmd-]`/`cmd-[` keep walking one line). Blocked/done ones stay in it with their mark.
Pinned agents are not repeated in it. The chips still filter it. MRU list: `agents.recent` (localStorage + shared), written by
`agents.js` `touchRecent`. `cmd-alt-b` (mod `agent-back`, palette "Back to previous agent") focuses the second MRU entry; press again to toggle back.
Spaces pane NOT changed. Patched in `sheet-side-ranch/agents.js` (patch re-made with `herdr-setup/save`).
