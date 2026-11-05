# TUIOS daily workflow (trial)

[TUIOS](https://github.com/Gaurav-Gosain/tuios) as a tmux replacement, kept close to the tmux workflow
(`terminal-workflow.md`). tmux is untouched: open a Ghostty window and type `tuios`, or `tmux` to go back.
Keys below are **leader `C-Space`** then the key, unless they say "no leader".

**Words.** TUIOS *session* = tmux session (one per unit of work). TUIOS *window* = a **pane**.
TUIOS *workspace* = a tmux **window** (tab), `opt+1..9`, 9 per session.

## Modes: terminal vs window
TUIOS has two modes. The left end of the bottom bar (dock) says which one you're in.
- **Terminal mode** (normal, TUIOS starts here): keys go to the program in the pane: fish, nvim, Claude.
- **Window mode** (pane manager): single keys are TUIOS commands, not typing.
  - **In:** `opt+Esc`, or `Esc` from some TUIOS screens, or a click on a pane's frame / empty desktop.
  - **Out:** `i` or `Enter` (back to typing in the focused pane).
  - **Keys there:** `h/j/k/l` focus · `H/J/K/L` swap panes · `n` new pane · `x` close pane · `z` zoom ·
    `m` minimize / `M` restore all · `r` rename · `t` tiling on/off · `-` `|` split · `opt+1..9` workspaces ·
    `?` all keys · `q` **quits TUIOS** (careful).
  - Typing turned into odd actions (panes closing, tiling flipping)? You're in window mode: press `i`.
- Every window-mode action also has a leader key, so you never *need* window mode.

## Which session am I in?
- **Top bar, left:** mode / leader state, then the **session name** (blue pill, like tmux), then the workspace tabs.
- **Top bar, right:** the session's **PR pill**, like tmux: `3472 ✓ approved` green · `… 2` yellow (checks running)
  · `✗ 1` red · grey once merged/closed. No PR = no pill. Updates when you switch or move focus, and every minute while checks run.
  Click it or **`F`** for the full PR panel.
- **Top bar, right:** the **attention pill** `● 7` = things that need you (red = urgent). Click it or **`m`** = the board
  ([attention.md](attention.md)).
- **Pane borders** carry the session's own colour (same colour as in the sidebar and switcher), so a switch is visible.
- Ghostty's window title can't show it yet (TUIOS has no `set-titles`).

## Sidebar (the rail on the right)
Shows sessions (worktrees grouped under their repo), the focused session's terminals, agents with their state,
and git status. **`Ctrl-b`** shows / hides it (`b` is Slack, like tmux). **`e`** puts the keyboard in it (then `j`/`k` move, `Enter` opens the row,
`Tab` next section, `/` find a pane, `?` its keys); **`Esc`** gives the keyboard back to the panes.
It never takes the keyboard by itself (window-mode `s` is unbound).

## Setup (once)
1. `brew install tuios` (0.11.1+), then `cd ~/dotfiles && stow tuios`.
2. Agent tracking for Claude: `tuios integration install claude-code --no-skill`
   (adds hooks next to yours in `~/.claude/settings.json`, backup `.tuios.bak`; they do nothing outside TUIOS).
3. `tuios`. First nvim inside TUIOS installs `tuios-nvim-navigator`.
4. After changing `[hooks]` in `config.toml`: `tuios restart-server` (sessions come back by themselves).

## The standard session (every repo / worktree)
```
workspace 1 "code"   edit: nvim (60%)  │  claude: Claude (40%)
workspace 2 "run"    run: a shell → split it for tests / lint / server
```
Built by `scripts/work-layout` whenever a repo session is made (`N`, `O`, `s`). The 60/40 comes from the
master-stack layout (`startup.layout`, `master_ratio = 60`): the first pane is left, every new pane stacks right. Every pane is a shell that
then runs its program, so quitting nvim or Claude leaves a prompt.

## Start the day
1. Ghostty → `tuios` → the session picker opens right in the terminal (type to filter, arrows, Enter).
   It attaches to that session, or makes it. `Esc` = nothing. `command tuios` skips the picker.
2. **`a`** jumps to the oldest agent needing you. **`A`** shows them all.
3. **`s`** to switch: running sessions first, then Worktrunk worktrees, sesh's `pd` / `nn` / `df`, zoxide dirs.
   Type to filter, Enter. A repo that has no session yet gets the standard layout.

## Bring in work from tmux (in-flight worktrees)
A worktree lives in TUIOS **or** tmux, never both (two Claudes would edit the same files).
1. In tmux: commit or note where you are. Quit that worktree's Claude (`/exit`). Optional: `tmux kill-session -t <name>`.
2. In TUIOS: **`s`** → pick the worktree (`experience-marketplace.seo-hreflang-sitemaps` …) → Enter.
   You get the standard layout in that folder.
3. Continue the old chat: in the claude pane `Ctrl-c`, then `claude --continue --ide`.
4. Dead worktrees (merged PRs): **`X`** from inside them, or `work done` in tmux.

## New unit of work (worktree)
1. **`N`** (from any session) → pick the **base repo** (main checkouts only; the current session's repo is first,
   so Enter takes it) → type the **branch name** → Enter.
   It fetches, then Worktrunk branches from the latest `origin/main` (the repo's default) into
   `~/work/.worktrees/<repo>.<branch>` and copies env files + `node_modules` (instant, ~0 disk).
   You land in a new session of the same name with the standard layout. `zan/fix` → `<repo>.zan-fix`.
   An error stays on screen until Enter. In a shell, `work new <branch>` skips the picker (current repo).
2. Someone's branch or PR to try: **`O`** → branch name (reuses its worktree, or makes one from `origin`).
3. Done: commit/push, then **`X`** → it lists loose work (uncommitted, unpushed, open PRs) and asks;
   removes the worktree, moves you to the repo's main session, closes the old session.
   Works from any pane of the session (it uses the session name). Worktree already gone? It just closes the session.
- `U` is TUIOS's own worktree tool (its own folder, no env copy). Not used; `N` is the one.

## Panes and workspaces
| Do | Keys |
|---|---|
| Move between panes (and nvim splits) | `Ctrl-h/j/k/l` (no leader) |
| Workspace 1 / 2 / … | `opt+1` / `opt+2` (no leader) |
| New pane (beside the focused one) | `c` |
| Split side by side · top/bottom | `\|` · `-` |
| Zoom one pane full screen | `z` (again to undo) |
| Name a pane (shows in lists and alerts) | `r` |
| Move pane to workspace N (and follow) | `opt+shift+N` (no leader) |
| Close pane | `x` |
| Resize: 50–90 % width | `L` then `5`–`9` · tidy all splits `=` |
| Clear the shell (Ctrl-l is nav) | `Ctrl-l` |

**Watching tests / lint / servers:** `opt+2` → in `run`, `|` or `-` for each job, `r` to name it
(`tests`, `lint`, `server`), start it. A command that runs **> 30 s** in a pane you're not looking at gives a Mac
banner when it ends: "✓ done: tests" or "✗ failed (1): lint". Servers never end, so they stay quiet.
Want it on screen while you work in `code`? `opt+shift+1` moves the pane there.

## Agents (the agent manager)
| Do | Keys |
|---|---|
| Next agent needing you (oldest first) | `a` (again for the next) |
| All agents: Needs you / Ready for review / Working / Idle | `A` |
| Jump to the newest finished turn | `Ctrl-o` |
| Go to any agent / session / pane by name | `Space` |
| Quick look at an agent's changes (TUIOS diff, notes back to it) | `v` |
| Adversarial review before you commit (hunk + reviewer Claude) | `R`, see below |

In the agents view (`A`): Enter jumps to the pane · `space` read and answer a question ·
`a` approve a permission · `i` reply · `f` this session / all · `s` sort · `/` search ·
`d` dismiss · `z` snooze · `u` undo · `?` all its keys.
In TUIOS review (`v`): file list + diff · `c` comment on a line · `S` send the comments to the agent · `u` only uncommitted.
Alerts: Mac banner when an agent needs you or finishes (not for the pane you're on). Sounds come from peon-ping.

## Review before you commit (hunk + adversarial Claude)
Same flow as tmux (`docs/terminal-workflow.md`, "Review before you commit"); only where it opens differs.
1. **`R`** opens workspace **3 "review"** in this session (`opt+3`; `R` again jumps back):
   hunk left (uncommitted changes, else the branch vs `main`), reviewer Claude right.
2. The reviewer first runs what our PR bots would say, so they find nothing new later:
   - **`[qlty]`** qlty smells (and qlty's linters where the repo has a `.qlty` config) on the changed lines.
   - **`[unblocked]`** team rules, past decisions and rejected approaches, from Unblocked.
   - **`[bug]`** its own bug hunt: edge cases, errors, security, races, missing tests.
   Each finding is a hunk note on the line, labelled. Claude takes a few seconds to start (qlty runs first).
3. Reply on each note in hunk (`R`: `accept` · `reject: why` · `why? …`), then type `go` in the reviewer pane.
   "Accept all [qlty]" works as one reply.
4. **`q` in hunk** closes both panes and clears the workspace name. Notes vanish then, so wait for the fixes.
More agents on one task: each needs its own worktree, so `N` per attempt.

## Review a teammate's PR
1. **`g`** → the `dash` session (gh-dash on workspace 1). → *Needs My Review* → **`E`** on a PR.
2. A throwaway checkout of the PR opens on the next free workspace of `dash` (`opt+2`, `opt+3`…, named `#<PR>`),
   and Claude (Opus) drafts the review with `/pr-review`. You stay in gh-dash; `E` on several PRs drafts them side by side.
3. Draft ready → the agent shows "needs you": Mac banner, **`a`** jumps there (or `opt+N`).
4. Reply: `post` · `post 1 3` · `post all` · `revise 2: shorter` · `none`. Posted = a **pending** review on GitHub:
   open the link, pick Approve / Request changes, Submit.
5. `/exit` in Claude → the pane closes, the checkout is deleted, the workspace name clears.
- Want to *run* the PR? **`T`** instead: its branch as a full worktree session (`work open`). Done → **`X`**.
- `pr-review` is shared with tmux: outside TUIOS it still opens a window in the tmux `dash` session.

## Popups (same letters as tmux)
| Key | Opens | Close |
|---|---|---|
| `s` | session picker (a scratch box, so it always gets the keyboard) | Enter / `Esc` |
| `g` | the `dash` session: gh-dash (made on first use) | switch away (`s`) |
| `b` | the `slack` session: slk, stays signed in (made on first use) | switch away (`s`) |
| `m` | the `board` session: the attention board (mentions, review requests, alerts, drafted reviews). [attention.md](attention.md) | switch away (`s`) |
| `F` | PR panel for this session: title, branch, author, `+/-`, review, every check (failures first). `o` first failure · `w` browser · `r` refresh (auto every 30 s) | `q` |
| `k` | k9s: pick dev / qa / prod | `:q` |
| `j` · `J` | notes (toggle, stays open) · quick todo → today | `j` · Enter |
| `G` | lazygit | `q` |
| `$` | Claude usage | any key |
| `*` | scratch shell (toggle) | `*` |
| `N` · `O` · `X` | work new / open / done | finishes by itself |
| `P` | command palette: every action + all of the above | `Esc` |
| `K` · `?` | keybind manager · help | `Esc` |
Which-key: pause after `C-Space`. Minimize moved from `m` to `Y` (`m` = the board).

**Boxes that switch sessions (`s`, `N`, `X`)** close first, then move you about half a second later
(`scripts/switch-later`). Switching while the box still ran made TUIOS keep the finished box, so the next press
showed its old screen. A switch that fails is logged in `~/.cache/tuios-switch.log`.
Stuck on an old screen anyway (from before this fix)? `x` closes that box, then press the key again.

## Copy out of a pane
- **`f`** letter hints on SHAs / paths / URLs → type the letters to copy (SHIFT = copy and type it).
- **`[`** copy mode: vim keys, `/` search, `v` select, `y` copy. `Esc` leaves.
- Mouse drag also selects.

## Closing the terminal, rebooting, getting it back
- **Close Ghostty / `d` (detach):** nothing stops. Later: Ghostty → `tuios` (or `tuios attach <session>`).
- **Reboot:** Ghostty → `tuios`. The server starts and restores every session: workspaces, panes and names,
  folders, last 1000 lines of each pane. Then:
  - Claude resumes its chat by itself (`resume_agents = auto`). The turn that was running is lost.
  - nvim reopens by itself in each `edit` pane (fish, `TUIOS_RESTORED`).
  - Tests / lint / servers stay off: `opt+2` and start them again (↑ Enter).
- **See saved sessions without starting:** `tuios ls`. Restore one by hand: `tuios resurrect <name>`.
- **Restart the server** (after hook changes, or if it's stuck): `tuios restart-server`.

## Organizing sessions
- One session per unit of work, named `<repo>.<branch>` (the worktree folder), like tmux.
- Main checkouts (`experience-marketplace`, `dotfiles`, `mega-dev`) are sessions too, same layout. Plain folders: one shell.
- Rename: `tuios rename-session NEW OLD` or `Ctrl-r` in the switcher (`S`). The sidebar (`Ctrl-b`) groups worktree
  sessions under their repo and shows agents.
- Close a session but keep its worktree: palette (`P`) → "Close session". `X` removes the worktree too.

## Differences from tmux
- No grouped popup submenus: popups are direct keys, all in the palette.
- TUIOS's own diff review is on `v` (`R` is hunk + adversarial Claude, like tmux). No phone alerts. Slack is a session (`b`), not a popup.
- PR merge / close: no keys on purpose; use the browser (`F` → `w`) or `gh`.
- sesh's per-repo startup commands don't run; every repo gets the standard layout instead.
- Command palette is `C-Space P`, not `Ctrl+P` (that stays fish history / nvim completion).

## Scorecard (fill in after a week)
| Must-have | ✓ / ✗ | Notes |
|---|---|---|
| Agent tracking + desktop alerts | | |
| Restart / restore (Claude resumes) | | |
| Session picker + worktree flow (`s`, `N`, `O`, `X`) | | |
| Vim navigation (nvim ↔ panes) | | |
| Notes / k9s / gh-dash | | |
| Copy out of a pane | | |
| Which-key / finding keys | | |
| Less config, nicer UI? | | |

## Undo
1. `tuios integration uninstall claude-code` (removes only TUIOS's hooks).
2. `cd ~/dotfiles && stow -D tuios && git rm -r tuios nvim/.config/nvim/lua/plugins/tuios.lua docs/tuios-workflow.md`,
   then delete the TUIOS block at the end of `fish/.config/fish/config.fish`. `work` keeps working in tmux as is.
3. Optional: `brew uninstall tuios`.

## Files
- `tuios/.config/tuios/config.toml`: keys, theme, hooks. fish sets `XDG_CONFIG_HOME`, so tuios reads
  `~/.config/tuios`, not Application Support.
- `tuios/.config/tuios/scripts/`: `work-layout` (standard session), `sesh-pick` (`s`), `dash` (`g`), `slack` (`b`), `pr-panel` (`F`),
  `review` (`R`; prompt + qlty run shared with tmux in `tmux/scripts/review-brief`),
  `pr-badge` (top-bar PR pill; data from tmux `pr-status`), `session-dir`, `cmd-done` (long-command banner),
  `board` (`m`, attention board; the rest lives in `attention/`, see attention.md),
  `switch-later` (session switch after a box exits; detaches with fork + setsid before the box closes, or
  TUIOS kills it with the box).
- `tmux/.config/tmux/scripts/pr-review`: gh-dash `E`, TUIOS or tmux.
- `fish/.config/fish/functions/work.fish`: `work new|open|done`, TUIOS sessions when run inside TUIOS.
- `fish/.config/fish/functions/tuios.fish`: `tuios` with no args opens the picker first.
- `fish/.config/fish/config.fish`: reopen nvim in `edit` panes after a reboot.
- `nvim/.config/nvim/lua/plugins/tuios.lua`: Ctrl-hjkl through nvim splits into TUIOS panes.
- Popups `J` and `$` reuse `~/.config/tmux/scripts/notes-todo` and `usage-pop`.
