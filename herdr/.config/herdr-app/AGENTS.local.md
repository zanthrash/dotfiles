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
- Templates (stowed from `~/dotfiles/herdr-core`): `implementer`, `implementer-auto`, `reviewer`, `reviewer-codex`,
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
- Pull requests, `cmd-shift-g` (mods `pr-panel`, `pr-diff`, from herdr-ranch, Apache-2.0, see their `NOTICE.md`): reads GitHub through `gh`.
  Worktrees for Fix CI / Fix comments / Start issue come from `wt switch` (no `-y`). Those buttons are NOT yet tried on a real PR.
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
  `setShared`; the board reads both and holds no limits. The poller reads a 256 KB transcript tail first, 3 MB only if needed.
- Decisions: Herdr gives no "waiting for you" signal, so idle agents are not guessed at (a text heuristic was tried and removed).
  Zones are absolute token counts, not % of a window: the window is not in the transcript or session file, and an assumed
  window makes 1M sessions cry wolf. 150k/300k are PROVISIONAL (this machine: median session peak 64k, p90 209k; 10 of 80
  sessions in 14 days passed 200k, 2 passed 400k), not research on where quality drops. Tune in `ctx.js`, then re-make the patch. Skipped from herdr-ranch: usage-bar, accounts,
  team-launch, requesters, command bar, installer.

Gotcha: edits to the symlinked mods (`agent-inspector`, `board-ranch`, `pr-*`, `inspector-toggle`) are NOT picked up live by an already-mounted block
(`herdr-app check` passes either way). Switch layout away and back (`cmd-shift-l` twice) to remount; edits to the real folder `sheet-side-ranch` do reload.

Tracked here: `mods/board-ranch`, `mods/pr-panel`, `mods/pr-diff`, `mods/agent-inspector`, `mods/inspector-toggle`, `keys.json`. NOT tracked: the clones of Herdr's own files
(`layouts/ranch.json`, `mods/sheet-side-ranch`): Herdr's redistribution terms are unestablished. Rebuild them with:

```sh
herdr-app do layout.clone '{"name":"main","as":"ranch"}'
cp -R ~/.config/herdr-app/mods/sheet-side ~/.config/herdr-app/mods/sheet-side-ranch   # not mod.clone: the patch expects the shipped text
cd ~/.config/herdr-app/mods/sheet-side-ranch && patch -p1 < ~/dotfiles/herdr/patches/sheet-side-ranch.patch
sed -i '' 's/"mod": "sheet-side"/"mod": "sheet-side-ranch"/' ~/.config/herdr-app/layouts/ranch.json
# inspector: add {"id":"inspector","type":"block","content":{"mod":"agent-inspector"}} as the 2nd child of the "panel-body" stack in ranch.json,
# and symlink: ln -s ../../../dotfiles/herdr/.config/herdr-app/mods/agent-inspector ~/.config/herdr-app/mods/agent-inspector
```

The patch was made against Herdr 0.1.20; after an app update, re-clone and re-apply, and expect conflicts.

## Zoom navigation (2026-12-06)

`ctrl-h/j/k/l` (mods `nav-left/down/up/right`): when the focused pane is zoomed, they walk the tab's panes as one line
(h/k = previous, j/l = next, no wrap) with `pane.focus`, which keeps the zoom. Unzoomed they use `pane.go`; in nvim they
forward the key as before. Native `pane.go`/`pane.focus` keep zoom (tested); the old unzoom-move-rezoom hack was janky and is gone.
`cmd-alt-arrows` and nav mode (`cmd-g`) hjkl still use plain `pane.go` (geometric, also keep zoom).
Order = `panes()` order for the tab (assumed to follow the split tree; unverified on L-shaped layouts).

Indicator: the zoom chip in the pane header reads `Zoomed · 2 of 4  ◀  ▶`. This is `mods/sheet-pane-zoom`, NOT tracked
(clone of Herdr's `sheet-pane`). Rebuild after an update:

```sh
herdr-app do mod.clone '{"name":"sheet-pane","as":"sheet-pane-zoom"}'
# in mods/sheet-pane-zoom/main.js replace the chip text `Zoomed · ${all.filter(o => o.tab === p.tab).length} panes`
# with: index of this pane among panes() of the same tab ("i of n"), plus ◀ if i>0 and ▶ if i<n-1
sed -i '' 's/"mod": "sheet-pane"/"mod": "sheet-pane-zoom"/' ~/.config/herdr-app/layouts/ranch.json
```

`main` layout still uses the stock header (no indicator).

## Third-party mods

herdr-ranch (allen-hsu, Apache-2.0): installed only `pr-panel` + `pr-diff` (patched). `agent-inspector` is patched and staged (above). Audited and skipped: `usage-bar`, `accounts`,
`space-folders`, the installer, `agent-team`. Not audited: `git-graph`,
`agent-toast`, `agent-restore`, `worktrees`. See `~/dotfiles/docs/herdr-coordinator.md` and `~/dotfiles/docs/herdr-ranch-audit.md`. Read source before installing anything that execs.
