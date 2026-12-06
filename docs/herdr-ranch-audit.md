# herdr-ranch audit: `agent-inspector` and `agent-team`

Static, read-only source audit of https://github.com/allen-hsu/herdr-ranch pinned to commit
`b9c7fea12ea64347366dd3bf79d2a1e767cb4e54` (2026-11-24). Nothing from ranch was installed or executed.
The only code I ran was a copy of ranch's `SECRET` regex against synthetic strings (`python3 -I`).
Judged against the mod rules in `~/.config/herdr-app/AGENTS.md`. Background:
[herdr-coordinator.md](herdr-coordinator.md).

## Verdicts

| Mod | Verdict | One line |
|---|---|---|
| `agent-inspector` | **Patch, then adopt** (staged, behind a cloned layout) | Read-only display, no network, no keychain. Needs 5 small patches. Useful for the context-blowup problem even without the statusline hook. |
| `agent-team` | **Skip as-is; rebuild a slim map if wanted** | Value depends on the `hc` team structure, and the cost and coupling are higher than for the inspector. The launch code rides along in the same bundle. |

## Findings common to both

- **No network.** No `fetch(` in either mod or its libs. No vendor endpoints. Only `usage-bar` hits those.
- **No credential stores read in the display paths.** `inspect.py`, `team.py` and `live.py` use only
  `accounts.session(pid)` and `session_files()`, which read `~/.claude/sessions/*.json` (session id, cwd, name).
  `accounts.py` has no keychain calls. The only path that reads `~/.claude.json` `oauthAccount` and Codex `auth.json`
  claims is `accounts.py list` via `accountsInfo()` (`lib/accounts.js:53`). I grepped both mods and `newteam.js`:
  **nothing calls `accountsInfo`**. See the `agent-team` section for the launch path, which does call
  `loadAccounts` and the mutating `syncAccounts`.
- **No shell with untrusted data.** `exec` and `subprocess` use argv arrays. The one `sh -lc "command -v ${bin}"`
  (`lib/newteam.js:57`) takes `bin` from a hardcoded `CLI` map.
- **Reads:** `~/.claude/projects/*/<sid>.jsonl` and its `subagents/`, `~/.claude/sessions/*.json`,
  `~/.claude/plugins/cache/*/*/*/hooks/hooks.json` (inspector), `~/.codex/**` (Codex only; not installed here),
  `hc get` / `hc read` (stdout only).
- **Writes outside the mod's folder:** `~/.cache/herdr-claude-status/` (dir `0700`, atomic `mkstemp` + `os.replace`).
  It holds `inspect-<sid>.json`, `team-*.json` and `inspect-<sid>.state`. These caches contain **prompt snippets
  and tool inputs/outputs**, redacted only by the weak regex below. It is not `~/.config/herdr-app/ranch`.
  AGENTS.md requires telling the user about any read or exec outside the mod folder before adding it. This note is
  that disclosure.
- **Redaction is thin (the README claim is true only for a narrow set).** One regex, copied into four files
  (`inspect.py`, `live.py`, `codexlog.py`; `team.py` uses `live`'s). I tested it on synthetic strings.
  - Redacted: `ghp_…`, `sk-ant-…`, `sk-proj-…`, `AKIA…`, `xox…`, `Bearer …`, `token=…`.
  - **Leaks:** `sk_live_…` (underscore), `"password": "…"`, `--password x`, `API_KEY: x`, `export SECRET_KEY=…`,
    JWTs (`eyJ…`), PEM private keys, `AIza…`, `npm_…`, `hf_…`, URL credentials (`postgres://u:p@host`),
    `aws_secret_access_key = …`, `curl -H 'X-Api-Key: …'`.
  - Spot-checked, not exhaustively traced: prompts (`team.py:302,318`, `inspect.py:543`), tool labels
    (`inspect.py:100`), hook commands (`inspect.py:326`) and `hc read` screen tails (`team.py:204`) are wrapped in
    `red()`; fields I did not trace may be emitted unredacted. **Not** redacted: the inspector's Config tab, which
    reads memory files with `readTextFile(full)` and shows them raw (`main.js:321`). The path comes from transcript
    data, so any file a transcript names can be opened, and "Open" and "Show in Finder" call `exec("open", …)` on it.
  - Everything stays local, so this matters mostly for screen-sharing and for the on-disk caches.
- **Pickle:** `inspect-<sid>.state` is a pickle loaded from the `0700` cache dir. Low risk (same user), but it is
  the only unsafe-deserialization spot. JSON would do.
- **Licensing:** `NOTICE` and `licenses/README.md` list `tabs-plus`, `files-plus`, `changes-plus` and
  `space-folders` as Herdr-derived. Neither of these two mods is listed, and their headers claim no derivation.
  They look original to ranch (Apache-2.0 repo). `newteam.js` and `ui.js` are ranch-own.

## `agent-inspector`

What it does: for the focused Claude Code (or Codex) agent it shows Overview, Trace (per-turn tokens, cache hit or
miss, tool/hook waterfall), Capabilities (skills and MCP descriptions cost in tokens) and Config (memory files,
hooks). It spawns `python3 inspect.py <addr>` for the **focused agent only**.

- **Actions beyond display:** none that touch agents. It can `layout.resize` its own panel and open files (`open -t`,
  `open -R`).
- **Load:** `load()` every 5 s for one agent, with an in-flight guard. `inspect.py` caches by file size and mtime and
  parses incrementally from the saved offset. A 250 ms timer does a string compare and redraws only when focus changes
  (or once a second while the cache countdown shows). This scales to 70 agents because only one is read at a time.
  The 5 s timer is **not gated on visibility** (`main.js:41`) and AGENTS.md says timers keep running while hidden, so
  it keeps polling the focused agent when the panel is off-screen. Subagent transcripts (`inspect.py:~867`) are re-read
  in full whenever the main transcript changes.
- **Layout coupling:** `"place": "none"`. Ranch's `focus` layout is the only place it appears
  (`layouts/focus.json:266`, block `inspector`). On stock `main` it must be opened as a pane mod
  (`pane.split {mod}`). Hard couplings: `layout.resize {id: "panel"}` (the Wide/Narrow button, a no-op without that node),
  the shared key `inspector.goto` (written by `command-bar`, not needed), and `ui.js` imports `layout()`/`run`.
- **Statusline hook is not needed for the main use case.** Without `~/.cache/herdr-claude-status/claude-statusline.json`:
  - Still works: Trace per-turn cost (computed from transcript `usage` and the `PRICES` table), cache hit rate,
    skills/MCP/memory token costs, hooks, and **context size in tokens** (`d.ctx`).
  - Missing: **context %** (needs `window` from the snapshot, so the tile falls back to showing raw tokens),
    session total cost, and the displayed model name. The user's `statusLine` is `npx -y ccstatusline@latest`;
    installing the hook means wrapping it. The snapshot script itself is benign (82 lines, numbers only, keyed by session
    id, atomic write), but its installer edits the status-line config. **Don't run the installer.**
- **Pricing:** `PRICES` includes `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, so this
  user's models are covered. Unknown models show no cost (graceful). I could not verify the numbers against an
  authoritative source; they are hardcoded and dated "2026-11". Treat cost as approximate.

### Minimal patch list (inspector)
1. Redaction: extend `SECRET` for the leaks above, **once**, in a shared module instead of four copies, and run
   `red()` on memory-file text before display (or drop inline file display and keep "Open").
2. Gate `load()` on visibility, or poll at 15–30 s when not focused. Drop the `layout.resize "panel"` button.
3. Window fallback: infer the context window from the model id (or a one-line config map) so `pct` works without the
   snapshot hook. This removes the only reason to touch `statusLine`.
4. Replace the pickle with JSON. Optionally move the cache to `~/.config/herdr-app/ranch/cache` or the mod's own folder.
5. Restrict "show file" to paths under `~`, `.claude` and the session cwd.

## `agent-team` (Team Map)

What it does: sequence-diagram timeline of a lead agent: its `hc run` children, its Claude subagents and the messages
between them, from transcripts plus `hc get`.

- **Launching agents:** the Map view itself only visualizes (`go()` calls `agent.focus`). But the bundle includes
  `newteam.js`, whose `start()` runs `run("terminal.open", {argv})`, reads ranch's `accounts.json` (`loadAccounts`,
  ids only) and, when a non-default account is active, runs the mutating `accounts.py sync claude`
  (`newteam.js:206-207`). It does not call `accountsInfo`, so it does not read `~/.claude.json` or Codex `auth.json`.
  It runs only when the mod is opened with `props.view === "new"`; the Map's "New team" button opens a separate
  `team-launch` mod, which is not installed, so it does nothing. Dead weight here, but agent-launching and
  account-mutating code inside a visualization bundle, and extra attack surface
  inside the bundle.
- **Load:** `team.py <lead> --teams` every 5 s. Per-lead results cache by transcript size, mtime and subagent mtime.
  `teams()` is **uncached**, and its filter (`if not kids and not t.get("agent"): continue`) lets **every live
  top-level agent** through. Each refresh runs `lead_session()` for all of them (one `hc get`, a session-file scan and
  a `~/.claude/projects/*/` glob per agent), plus one `hc get` per child and a subagent-meta glob. With ~70 agents
  that is 70+ serial `hc` spawns per refresh; with a 5 s timer and a busy guard it is near-continuous polling while
  the map is open. When the transcript changes, `timeline()`
  re-parses the whole file (`team.py:282`). Page mode gates polling on `pageActive() === "team"`; overlay mode polls
  while open.
- **Layout coupling:** page mode needs ranch's `center` stack and `work-body` (`closePage`/`layout.select`).
  Overlay mode (`overlay: {kind: "window"}`) works without them, and `go()` only calls `closePage()` when `this.page`.
  It would need a key bound to `mod.open agent-team`. This is untested.
- **Fit to this user:** it shines only when agents run `hc run` children or heavy Claude subagents. Their coordinator
  pattern does use `hc` workers, but the board-style cross-repo view the user asked for is a different problem.
  `agent-team` doesn't give a 70-worktree overview.

### Minimal patch list (if adopted anyway)
Remove `newteam.js`, `accounts.js` and the "New team" button from the bundle (a security fix: it removes the
agent-launch and `accounts.py sync` path). Cache `teams()` for 15 s. Skip agents with no children and no subagent dir
before calling `lead_session()`. Share the same redaction fix as above.

## Recommendation and next step

1. **Inspector:** stage it only after the patches above (1, 2 and 3 are the ones that matter). Clone the stock `main`
   layout (`herdr-app do layout.clone`), put the patched mod under
   `~/dotfiles/herdr/.config/herdr-app/mods/agent-inspector/` as a copy (never a symlink to the ranch clone), add it as
   a right-panel block or a split pane, run `herdr-app check`, and switch with `ctrl-shift-l`. Reset with
   `ctrl-alt-shift-escape`. Do not run `install.sh` or the `--statusline` installer.
   Note: AGENTS.md says `exec`/`hc` still run during `herdr-app check`, so with an agent focused the check runs the
   patched `inspect.py` against that agent's real transcript. Acceptable once it is the user's patched copy.
2. **Team Map:** skip. If a team view is wanted, write a slim one over `hc ls` and `herdr-app ls` with no transcript
   reads.
3. Nothing is installed. Ask the user before staging.

## Not verified

- Behavior in the running app. Everything here is from reading source plus the regex test.
- The `PRICES` figures.
- Whether the patched inspector works on the stock `main` layout (needs a `herdr-app check` and a visual pass).
