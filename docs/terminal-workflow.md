# Terminal workflow

One Ghostty window. Inside it, tmux. Every app and every branch you work on gets its own **session** with
nvim, Claude, and a shell already laid out. Everything else (PRs, CI, conflicts, k8s) is one key away.

Built 2026-10 (planning notes are kept locally in `docs/wayfinder/`, git-ignored).
All config lives in this repo and is linked into place with `stow`.

> **Lost? Press `C-Space` then `Space`.** A which-key menu shows every action, grouped (work · PRs · agents · k8s ·
> sessions · windows · panes · tmux). `C-Space` then `K` lists every custom key; `C-Space` then `?` lists all keys.

---

## 1. The picture

```
Ghostty
└── tmux                                   status bar:  [session]  1 code  2 shell ●   󰚩 1 waiting  PR 3472 ✓  14:05
    ├── session  web-app                         ← main checkout of an app
    │   ├── window 1 "code"   ┌──────── nvim ────────┬── Claude ──┐
    │   │                     │                      │ claude --ide│
    │   │                     └──────────────────────┴────────────┘
    │   └── window 2 "shell"   dev server, tests, gh, k9s-here …
    ├── session  web-app_TICKET-123              ← a worktree = one branch = one PR (or one stack)
    ├── session  orders-service
    └── session  dash                              ← gh-dash, always running
```

| Word | Means | Made by |
|---|---|---|
| **session** | one checkout: the main repo, or one worktree | `sesh` (`C-Space s`, `work new`, `work open`) |
| **worktree** | a second folder of the same repo on another branch, in `~/work/.worktrees/<repo>.<branch>` | `wt` (via `work`) |
| **window** | a tab inside a session (`code`, `shell`) | sesh layout, or `C-Space c` |
| **pane** | a split inside a window (nvim, Claude) | sesh layout, or `C-Space \|` / `C-Space -` |

Each tool keeps to one job: `wt` = worktrees, `sesh` = sessions, `gh` = GitHub, and the small fish
function `work` just calls them in order.

---

## 2. How to read keys

- **`C-Space`** is the tmux *prefix*. Press `Ctrl+Space`, let go, then press the next key.
  The session name in the top-left turns **orange** while the prefix is armed.
- **`C-Space` then `C-Space`** sends a real `Ctrl+Space` to the app (e.g. nvim completion).
- Keys marked *(no prefix)* work directly.
- **`<leader>`** is `Space` in nvim (normal mode).

---

## 3. A day, start to finish

### Start the day
1. Open Ghostty, run `tmux a` (or `sesh connect dash` if tmux isn't running).
2. **`C-Space g`** → the `dash` session (gh-dash). Scan the sections:
   *My Pull Requests · Needs My Review · Reviewed by Me · My Apps · Involved*.
3. **`C-Space s`** → session picker. Type a few letters of an app, `Enter`.
4. **`C-Space L`** flips back to the session you were just in. Use it constantly.

### Start a unit of work (a PR)
1. From any session: **`C-Space N`** → pick the base repo (this session's repo is first) → type a branch name → `Enter`.
   It branches from the latest `origin/main`. (`work new <branch>` in a shell: current repo, no picker.)
2. You land in a new session: worktree ready, env files and `node_modules` copied in (seconds, not minutes),
   nvim on the left, Claude on the right, a `shell` window behind.
3. Planning a *stack* of PRs? In the `shell` window: `gsi <branch>` makes this branch the bottom layer.
   Add layers with `gsa <next-branch>`; move with `gsu` / `gsd` / `gst` / `gsb`.

### Code with Claude beside you
| Do | Keys |
|---|---|
| Move between nvim splits and tmux panes | `Ctrl+h/j/k/l` *(no prefix)* |
| Resize | `Ctrl+Alt+h/j/k/l` *(no prefix)* |
| Zoom a pane to the full window (and back) | `C-Space z` |
| Send selected lines to Claude | visual select, `<leader>aS` |
| Add the current file to Claude | `<leader>ab` |
| Accept / deny Claude's proposed diff | `<leader>ay` / `<leader>an` |
| Focus the Claude pane from nvim | `<leader>aF` (or just `Ctrl+l`) |
| New line in Claude's prompt | `Shift+Enter` |

Claude connects to the nvim in the same worktree by itself. If not, type `/ide` in Claude.
If you quit Claude, the pane stays as a shell. Run `claude --ide` to bring it back.

### Juggle several things
- The status bar is a row of rounded modules: session (green, orange while the prefix is armed) · windows as
  [icon name][number] (number orange = current; `shell` windows show what runs in them, e.g. `fish`, `node`) ·
  `󰚩 N waiting` agents · green `N todo` (open todos in today's daily note; click → notes) · branch · PR (coloured by its checks) · a red **`PROD`** when plain `kubectl` points at a
  prod cluster · clock. Panes get a label on their border (`nvim`, `claude`) when a window has more than one;
  inactive panes are dimmed.
- **`C-Space s`** jumps to any session. **`C-Space L`** jumps back.
- When a Claude **needs you** (permission, a question, plan approval), its window gets an orange **`●`** and the
  status bar shows **`󰚩 N waiting`** (how many, across all sessions). When it **finishes**, the window gets a green
  **`✓`** instead; the `✓` clears once you visit that window.
- **`C-Space a`** jumps to the next Claude that needs you, then the finished ones. Press again to cycle.
- **`C-Space A`** (or click the `N waiting` pill) lists **every** Claude: needs-you first, then done, working, idle,
  each with how long it's been that way, its uncommitted `+/-` lines, and a live preview. Keys: **Enter** go ·
  **`d`** its diff in hunk (`q` back to the list) · **`o`** open its PR · **`i`** type one line to it
  without leaving the list · `j`/`k` move · `Esc` close.
- **Alerts.** A Claude that needs you pops a Mac notification ("Claude needs you · session · machine"); click it to
  jump to that pane. It clears itself once the agent moves on. Away from the desk (no mouse/keyboard for 2 min, or
  screen locked) and still waiting a minute later → a push to your phone (ntfy). Only the machine and session name
  are sent, never code. Peon-ping still plays its sounds. Settings: `~/.config/agent-notify.conf` (§8).
- **`C-Space $`**: Claude usage today and in the current 5-hour block (ccusage). Any key closes it.

### Alerts: set up, test, fix (once per machine)
1. **Mac:** run `terminal-notifier -title test -message hello`. Click **Allow**, then in System Settings →
   Notifications → *terminal-notifier*: Allow on, style **Banners** or **Alerts** (not None). If it lands only in
   Notification Center: check Focus / Do Not Disturb, screen sharing, and "Scheduled Summary".
2. **Phone:** `cp tmux/.config/tmux/agent-notify.conf.example ~/.config/agent-notify.conf`, set `machine=` and a
   topic (`echo "agents-$(openssl rand -hex 12)"`). In the ntfy app subscribe to that topic on **ntfy.sh**.
   Allow ntfy notifications on the phone (iPhone: Settings → Notifications → ntfy; Android: also Battery →
   Unrestricted). Messages only after a pull-to-refresh = the phone's notification setting is off.
3. **Claude's own alert off:** in any Claude, `/config` → notifications off (ours replaces it).
   peon-ping: `peon notifications off` (sounds stay).
4. **Test** (in a shell pane):
   ```
   tmux set -p @agent waiting; ~/.config/tmux/scripts/agent-notify waiting "$TMUX_PANE"
   ```
   Mac notification appears → click it from another session: you land back in this pane. Leave the Mac alone
   ~2.5 min → phone push "<machine>: <session>". Reset:
   `tmux set -pu @agent; ~/.config/tmux/scripts/agent-notify working "$TMUX_PANE"`.
   Raw phone test: `curl -d hi "https://ntfy.sh/$(sed -n 's/^ntfy_topic=//p' ~/.config/agent-notify.conf)"`.

### Review before you commit (hunk + adversarial Claude)
Your coding Claude is done (green **`✓`**, or **`C-Space a`** takes you there). Check its work before committing.

1. **`C-Space R`** opens a **review** window in this session.
   - **Left: hunk.** The file list and every changed line: uncommitted changes, or (if none) the whole branch vs `main`.
   - **Right: a reviewer Claude**, already told to be suspicious. It first checks what our PR bots would flag:
     `[qlty]` qlty smells/linters on the changed lines, `[unblocked]` team rules and past decisions (Unblocked),
     then `[bug]` its own hunt: edge cases, security, missing tests. Starts a few seconds late (qlty runs first).
   - `C-Space R` again just jumps to that window.
2. **Look around** while it works: `j`/`k` line · `]`/`[` next/prev change · `.`/`,` next/prev file ·
   `s` file list · `/` search · `?` all keys.
3. **Read the findings.** The reviewer pins each one as a **note on the exact line** and jumps you to the first.
   `a` shows/hides notes · `}`/`{` next/prev chunk with a note. Each note says what's wrong, how it breaks, and a fix.
4. **Answer each note.** On a note press **`R`** (reply): `accept` · `reject: <why>` · `why? …`.
   `c` = your own note on any line. `Ctrl+S` saves, `Esc` cancels, `E` edits, `D` deletes.
5. **Type `go` in the reviewer pane** (`Ctrl+l` to get there). It reads your replies, fixes what you accepted,
   answers questions, skips rejects, and replies "Addressed: …" on each fixed note. hunk reloads as files change.
6. **Again if needed:** reply to new notes, type `go`.
7. **`q` in hunk** closes the window (and the reviewer). Commit as usual (`C-Space G` / `<leader>gg`).
   The reviewer never commits.

Watch out:
- **Notes vanish when hunk closes.** Don't `q` until the reviewer has finished fixing.
- **Two Claudes, one folder.** Let the coding Claude rest while the reviewer fixes, or they edit the same files.
- **Just want to see a diff?** `d` in `C-Space A` opens hunk for that agent, no reviewer.

### Commit, push, open the PR
1. **`<leader>gg`** in nvim → lazygit. `Space` stages a file, `a` stages all, `c` commits, `P` pushes.
2. Open the PR from the `shell` window: `gh pr create` (or `gsp` to submit a whole stack as drafts).
3. The status bar now shows this branch's PR: `PR 3472 ✓` green · `✗ 2` red (failing) · `… 4` yellow
   (running) · `● changes` orange (changes requested). Updates about once a minute.

### CI failed
- **`C-Space F`** → checks for this branch, failures first in red. Press **`o`** to open the first failure's
  CI page in the browser (logs stay in your CI).

### Review a teammate's PR
1. **`C-Space g`** → gh-dash → *Needs My Review* → **`E`** (examine). A window `pr-<number>` opens in the
   `dash` session with a throwaway checkout of the PR, and Claude (Opus) drafts the review with `/pr-review`.
   You stay in gh-dash; press `E` on several PRs and they draft side by side.
2. Draft ready → the window gets the orange **`●`**. **`C-Space a`** jumps there.
3. Read the numbered draft and reply: `post` (blocking + suggestions) · `post 1 3` · `post all` (incl. nits) ·
   `revise 2: shorter` · `none`. Posted comments are saved as a **pending** review: open the link, pick
   Approve / Request changes, Submit.
4. Quit Claude (`/exit`). The window closes and the checkout is deleted. No branch, no session to clean up.
- Want to *run* the PR? **`T`** instead: its branch in a full session (worktree, nvim, Claude). Done → **`C-Space X`**.

### Resolve merge conflicts (rebase, merge, or stash)
**In short:** `<leader>gm` → on each conflict `]x` then `<leader>mh` / `ml` / `mb` (or edit) → `<leader>md`
→ next file comes up by itself → after the last one the window closes → `conflict-done` in a shell → run the
command it prints.

**Get into it**
- **Rebase onto main:** `<leader>gg` → lazygit → `3` (branches) → `origin/main` → **`r`**. Stacks: `gss` instead.
- **Stash / autostash** (e.g. `pull --rebase --autostash`): no command; git just leaves files conflicted.
- On conflict: **`q`** out of lazygit, then in nvim **`<leader>gm`**. (`C-Space z` first gives it the whole window.)
- Never `git mergetool`: if it's interrupted it leaves `*_BACKUP_/_BASE_/_LOCAL_/_REMOTE_*` junk files behind.

**The screen** (WebStorm-style; `g Ctrl-x` cycles layouts, e.g. to see BASE)
```
 LEFT (ours) │ RESULT (the real file, you edit) │ RIGHT (theirs)
```
In RESULT: **pink** lines are the markers, the **green** block came from LEFT, the **blue** block from RIGHT,
the dim gray block is BASE (what both started from). Window titles say which side is which.

⚠️ Which side is *you*:
| Situation | LEFT (ours) | RIGHT (theirs) |
|---|---|---|
| merge (`git merge main`) | **you** | main |
| rebase (`r` in lazygit, `gss`) | main | **you** (your commit being replayed) |
| stash / autostash | upstream (committed) | **you** (your uncommitted edits) |

**Keys** (in the merge window; `Space m` lists them)
| Do | Keys |
|---|---|
| Next / previous conflict | `]x` / `[x` |
| Take LEFT / RIGHT | `<leader>mh` / `<leader>ml` |
| Take BOTH (left, then right) | `<leader>mb` |
| Take BASE / NONE | `<leader>mB` / `<leader>mx` |
| Whole file LEFT / RIGHT / NONE | `<leader>mH` / `<leader>mL` / `<leader>mX` |
| **File done**: save, mark resolved, jump to next conflicted file | `<leader>md` |
| Next / previous file · file list · all keys | `Tab` / `Shift+Tab` · `<leader>e` · `g?` |
| **Close** the merge window (any time) | `<leader>mq` (not `<leader>bd`: it breaks the layout) |

After the last file's `<leader>md` the window **closes by itself** and says: run `conflict-done`.

Mixed answer? `<leader>mb` (both), then edit RESULT like normal code until it's right, then `<leader>md`.
`<leader>md` refuses while markers are left.

**Deleted on one side, edited on the other** (status `DU` / `UD`; diffview says "Failed to create diff
buffer", that's normal: one side has no file). No blocks to pick, so choose the whole file:
`<leader>mH` / `<leader>mL` = keep that side. If that side deleted it, the file is deleted (`git rm`);
if it edited it, the edit is kept (`git add`). Then it jumps to the next file.

**Finish** (after the window closes)

Run **`conflict-done`** in a shell (`conflict-done --full` also runs type-check + `nx affected` lint/test).
It checks, then prints the exact next command for your case. It never continues, commits, pushes or drops for you.

The same by hand:
1. **Nothing left:**
   - `git diff --name-only --diff-filter=U` → empty (no conflicted files)
   - `rg -l '^(<<<<<<<|>>>>>>>)( |$)'` → empty (no markers)
   - no `*_BACKUP_*` / `*_BASE_*` / `*_LOCAL_*` / `*_REMOTE_*` / `*.orig` files (`git status`); delete any
2. **Still works:** `tc`, then `pnpm exec nx affected -t lint,test`.
3. **Next step, by case** (`conflict-done` tells you which):
   | Case | Next |
   |---|---|
   | rebase | `git rebase --continue` (lazygit: `m` → continue). More commits may conflict: resolve, repeat. When it's finished: **`git push --force-with-lease`** (stacks: `gsp` / `gss`) or the PR won't update. |
   | merge | `git commit --no-edit` (lazygit: `c`) |
   | cherry-pick | `git cherry-pick --continue` |
   | stash / autostash | no continue: `git restore --staged .` (your edits go back to uncommitted) → `git status` (check it's all there) → **commit it** → only then `git stash drop stash@{N}` (the `autostash` one; check `git stash list`). Until then the stash is your backup. |
4. `rerere` remembers each fix. If the same conflict comes back, git resolves it for you.

Pause any Claude agents in that worktree while you resolve. They'd edit the same files.

### Is it healthy in k8s?
- **`C-Space k`** → menu → **`d`**ev / **`q`**a / **`p`**rod. k9s opens in a popup, showing only this app's pods.
  Prod is read-only (twice locked). Not logged in? The popup tells you which login command to run (`$K9S_HERE_LOGIN`).
- In k9s: `l` logs · `d` describe · `/` filter · `:` jump to a resource (`:deploy`, `:svc`) · `?` help · `q`/`Esc` back.
- From any shell: `k9s-here [dev|qa|prod]`.

### Restart tmux (upgrade, reboot) and get everything back
tmux saves every 15 min (resurrect + continuum) and restores when it starts. On restore:
- **sessions, windows, panes and their old screen text** come back;
- **nvim** and **`gh dash`** are restarted in their panes;
- **each Claude** comes back with **its own chat** (`claude --resume <id>`, by tmux-assistant-resurrect). A Claude
  started *before* that plugin was installed has no recorded chat: run `claude --continue --ide` in that pane.

Do it:
1. `C-Space C-s` (save now), then `tmux kill-server`, then `tmux`.
2. Wait for "Tmux restore complete!". Check a `code` window: nvim left, Claude right with its old chat.
   A Claude that doesn't see nvim: type `/ide` in it.

**If it didn't come back** (panes are only `fish`, nvim and Claude missing):
- **Most likely cause (fixed 2026-10-22):** resurrect puts the old screen text back with `cat`, and our `cat` is
  `bat`. If bat opens its pager, the pane sits in it (`:` at the bottom), and the keys resurrect types to start
  nvim / Claude land in the pager and are lost. Our `cat` now uses `--paging=never`
  (`fish/.config/fish/my_functions.fish`). **Keep that flag**, or turn off `@resurrect-capture-pane-contents`.
- **Act before the next auto-save** (≤ 15 min), or it overwrites the good save with "just shells". Back up first:
  `cp -p ~/.local/share/tmux/resurrect/{assistant-sessions.json,$(readlink ~/.local/share/tmux/resurrect/last)} /tmp/`
- A pane stuck in a pager: press `q`.
- **`C-Space C-r` (restore again) only restarts Claude.** resurrect won't start nvim / `gh dash` in panes
  that already exist. Start those by hand (or type them into the idle panes).
- Logs: `~/.local/share/tmux/resurrect/assistant-save.log` (what was recorded) and `assistant-restore.log`
  (what was resumed).

### Finish a unit of work
- **`C-Space X`** in the worktree's session. It checks for: uncommitted/untracked files, commits not on
  GitHub, and open PRs (every layer of a stack). If anything is found it asks. Answer `y` to throw it away.
  Then it removes the worktree, takes you to the app's main session, and closes this one.
- Shell form: `work done` (asks) · `work done --force` (doesn't ask). The main checkout is never removed.
  Branches with unmerged commits are kept, so nothing is truly lost.

---

## 4. Cheat sheets

### tmux (prefix = `C-Space`)
| Keys | Does |
|---|---|
| `Space` | **which-key menu** (everything below, grouped) |
| `s` | session picker (sesh): open sessions, then pinned apps + zoxide repo roots by use. Type `pd`/`nn`/`df` = jump to dash/notes/dotfiles; `#` = number keys; `ctrl+x` = kill |
| `S` | tmux's session tree |
| `L` | last session |
| `N` | **new work**: branch → worktree → session |
| `O` | **open** an existing branch / PR as a session |
| `X` | **done**: check, remove worktree, close session |
| `G` | **lazygit** for this repo, in a popup (`q` closes) |
| `R` | **review** window: hunk + adversarial Claude (see *Review before you commit*) |
| `*` | scratch shell in this folder, 90% popup (`exit` / `Ctrl+D` closes, nothing kept) |
| `b` | **Slack** (`slk`) popup; keeps running in a hidden `slack` session |
| `j` / `J` | **notes** popup (today's daily) / one-line todo → today's daily |
| `e` | **superfile** (`spf`) in this folder, popup (`q` closes) |
| `g` | gh-dash session |
| `F` | PR checks for this branch (`o` = open failure) |
| `k` | k9s for this repo: `d` dev · `q` qa · `p` prod (read-only) |
| `a` | next Claude that needs you (then done ones) |
| `A` | all Claudes: Enter go · `d` diff (hunk) · `o` PR · `i` type to it |
| `$` | Claude usage: today + current 5h block (rename session moved to the Sessions menu) |
| `c` | new window (same folder) |
| `\|` / `-` | split side-by-side / top-bottom (same folder) |
| `z` | zoom pane |
| `x` | close pane |
| `1`…`9` | go to window N |
| `[` | scroll / copy mode (`v` select, `y` copy, `q` quit) |
| `C-l` | clear the shell (since `Ctrl+l` alone moves panes) |
| `Tab` | grab text on screen (extrakto): fuzzy-pick a path / URL / hash → copy or insert · menu: `Space` → `P` → `/` |
| `f` | letter hints on screen (tmux-fingers): type the letters on a SHA / path / URL → copied; SHIFT+letters → copied and pasted. `M-f` = jump the cursor there · menu: `Space` → `P` → `y` |
| `C-s` / `C-r` | save / restore all sessions (resurrect; also auto-saved every 15 min and restored when tmux starts). Each Claude pane resumes its own chat (tmux-assistant-resurrect) |
| `I` / `U` / `T` | plugins: install / update / manager UI (tpack) |
| `r` | reload tmux config |
| `K` / `?` | my keys / all keys |
| `d` | detach (tmux keeps running) |
| *(no prefix)* `Ctrl+h/j/k/l` | move: nvim split ↔ tmux pane |
| *(no prefix)* `Ctrl+Alt+h/j/k/l` | resize |

### Popups (what happens inside)
A popup floats over your pane and takes every key until it closes. tmux keys don't reach the pane underneath.
Two kinds: **one-shot** (closes when its program ends, nothing kept) and **kept** (a hidden session you peek
into; `C-Space d` hides it and it keeps running; quitting the app inside ends it).

| Key | Popup | Inside | Closes | Kept? |
|---|---|---|---|---|
| `s` | sesh picker | type to filter · `pd`/`nn`/`df` jump · `#` numbers · `ctrl+x` kill · Enter go | Enter / `Esc` | no |
| `A` | all Claudes | `j`/`k` move · Enter go · `d` hunk · `o` PR · `i` type to it | Enter / `Esc` | no |
| `$` | Claude usage (ccusage) | read | any key | no |
| `N` / `O` / `X` | `work new` / `open` / `done` | answers its prompts | when done; on error waits for Enter | no |
| `F` | PR checks | `o` opens first failure in browser | any key | no |
| `G` | lazygit (this folder) | lazygit keys | `q` | no |
| `e` | superfile (this folder) | spf keys | `q` | no |
| `k` → `d`/`q`/`p` | k9s for this repo | `l` logs · `d` describe · `/` filter · `?` help | `:q` / `Ctrl+c`; on error waits for Enter | no |
| `*` | scratch shell (this folder) | any shell work | `exit` / `Ctrl+D` | **no**: history and state thrown away |
| `J` | quick todo | type one line, Enter | Enter (empty = cancel) | no |
| `j` | notes (`notes` session) | nvim | `C-Space d` hides | **yes** |
| `b` | Slack (`slack` session) | slk | `C-Space d` hides | **yes** (quit slk = gone) |
| `K` | my keys | `less`: `/` search | `q` | no |
| `Tab` | extrakto | type to filter · Enter copy · `Tab` insert | Enter / `Tab` / `Esc` | no |

`C-Space R` (review) and `C-Space f` (letter hints) aren't popups: review is a normal window, hints draw over the pane.

Later, maybe: a scratch shell that stays alive (per session) and can be resized or turned into a window.
Options looked at 2026-10-20: tmux-floax plugin, tmux 3.8's own floating panes (now running), or the
`notes-pop` pattern. Parked.

### Shell (fish)
| Type | Does |
|---|---|
| `work new [branch]` | worktree + session (same as `C-Space N`) |
| `work open [branch]` | existing branch / PR → its worktree + session |
| `work done [--force]` | finish (same as `C-Space X`) |
| `conflict-done [--full]` | after resolving conflicts: check nothing is left, print the next step (rebase / merge / stash) |
| `gsi` `gsa` `gsu` `gsd` `gst` `gsb` | gh stack: init, add layer, up, down, top, bottom |
| `gsv` `gss` `gsp` `gsm` | gh stack: view, sync + prune, submit, merge |
| `k9s-here [env]` | k9s for this repo |
| `lg` | lazygit (prefer `<leader>gg` inside nvim) |

### nvim (`<leader>` = Space)
| Keys | Does |
|---|---|
| `<leader>gg` | lazygit |
| `<leader>gm` | diffview: merge conflicts (then `<leader>m…` keys, see *Resolve merge conflicts*) |
| `<leader>mh` / `ml` / `mb` | in the merge window: take LEFT / RIGHT / BOTH for this conflict |
| `<leader>mH` / `mL` | whole file LEFT / RIGHT (also settles deleted-vs-edited files) |
| `<leader>md` / `<leader>mq` | file done (save, resolve, next) / close the merge window |
| `<leader>gv` | diffview toggle |
| `<leader>gF` | file history |
| `<leader>aS` | send selection to Claude (visual) / add file (file tree) |
| `<leader>ab` | add current buffer to Claude |
| `<leader>ay` / `<leader>an` | accept / deny Claude diff |
| `<leader>aF` | focus Claude |
| `<leader>aa` `<leader>as` | sidekick: toggle / pick another CLI agent |

### Languages and tests in nvim
TypeScript, Java, Python, Go and Rust each get a language server (go-to-definition, errors as you type) and
run tests through neotest with the same keys: `<leader>tt` run file · `<leader>tr` nearest · `<leader>ts`
summary · `<leader>to` output · `<leader>tl` last.
- **Java, once per machine:** press any `<leader>t` key in a Java file, then `:NeotestJava setup` → *Yes, download*.
  jdtls runs on mise's Java 21 by itself; each project still builds with the JDK it pins (`.tool-versions`).
- **Python:** tests are found when the project has a `pyproject.toml` / `pytest.ini`; pytest must be in the project's venv.

### Markdown in nvim
| Do | Keys |
|---|---|
| Rendered ↔ raw (raw always shows while typing) | `<leader>um` |
| Browser preview (live, scroll-synced, mermaid) · stop | `<leader>cp` · `<leader>cP` |
| Distraction-free | `<leader>uz` |
| Fold / unfold a heading section | `za` (`zR` open all, `zM` close all) |
| Next list item / checkbox (outside the vault) | `Enter` in insert mode continues `-`, `1.`, `- [ ]` |
| Fix a spelling / grammar hint | `<leader>ca` on it (harper) · `z=` (spell) |

Images and ```` ```mermaid ```` blocks render inline. Callouts (`> [!note]`) get boxes. Notes in `~/Notes` are
never auto-formatted; repo docs format with prettier + markdownlint on save. Vault keys: `<leader>n…`.

### lazygit
`1`–`5` panels · `Space` stage · `a` stage all · `c` commit · `P` push · `p` pull · `r` (branches) rebase
onto selected · `m` merge/rebase menu (continue/abort) · `e` edit file in nvim · `?` help · `q` quit.

### gh-dash
`j/k` move · `o` open in browser · **`E` Claude review** · **`T` open as session** (ours) · `?` shows every other key
(diff, comment, approve, watch checks, switch sections…). Learn them from `?`; they change between versions.

---

## 5. Key-clash audit

Checked: Ghostty, tmux, nvim (nvim-next), fish (vi mode), Claude CLI, lazygit, gh-dash, k9s.

**No tmux key shadows an nvim key.** Pane movement is shared on purpose: smart-splits tells tmux when a pane
runs nvim, and tmux passes the keys through.

Deliberate trade-offs, all accepted:

| Key | Taken by | Lost in | Use instead |
|---|---|---|---|
| `Ctrl+l` | pane nav | fish, Claude: clear screen | `C-Space C-l` |
| `Ctrl+k` | pane nav | fish, Claude: delete to end of line | fish vi normal `D`; Claude: `Ctrl+u` then retype |
| `Ctrl+j` | pane nav | Claude: newline | `Shift+Enter` |
| `Ctrl+h` | pane nav | fish: backspace | Backspace key |
| `Ctrl+Space` | tmux prefix | nvim: manual completion popup | `C-Space C-Space` (it pops up on its own anyway) |
| `s`, `L`, `-`, `Space`, `O` (after prefix) | sesh / split / which-key / work open | tmux defaults (session list, last client, delete buffer, next layout; `O` was free) | `S` = old session tree; layouts via menu `Panes…` |
| `T` (after prefix) | tpack plugin UI | (was free) | gh-dash's own `T` is unaffected (different program) |
| `<leader>c*` (diffview's conflict defaults) | **turned off**: LazyVim code actions win | diffview's `co/ct/cb/ca` picks | `<leader>m…` (merge, by side) |
| `<leader>bd` in the merge window | (not remapped) | breaks diffview's layout | `<leader>mq` closes it properly |
| `$` (after prefix) | Claude usage popup | tmux rename-session | menu `Sessions…` → Rename |
| `f`, `M-f` (after prefix) | tmux-fingers hints / jump | tmux find-window | `C-Space s` (sesh) or `S` (tree) |
| `J` (tmux-fingers default jump key) | kept as notes todo | (fingers' jump moved to `M-f`) | |
| `<leader>aa/ad/af/as` | sidekick | claudecode's defaults | claudecode moved to `ay/an/aF/aS` (nvim-2026 ticket 06) |

To check when you first press every key (they can't be confirmed without a person at the keyboard):
- `Ctrl+j/k` inside **lazygit opened from nvim** should move commits down/up. Inside `lg` from a plain shell
  they move tmux panes instead. Prefer `<leader>gg`.
- `Ctrl+k` inside the **k9s popup** should *not* reach k9s (where it means "kill pod"). Good if so.

System keys: macOS's "Select previous/next input source" shortcut (`Ctrl+Space`) must stay **off**.
Ghostty sets `macos-option-as-alt = true` so `Ctrl+Alt+…` and LazyVim's `Alt+j/k` work.

---

## 6. Where things live

| Thing | File (in `~/dotfiles`) |
|---|---|
| tmux | `tmux/.config/tmux/tmux.conf` (keys), `theme.conf` (look), `menus.conf` (which-key), `scripts/` (helpers); plugins via tpack in `~/.local/share/tmux/plugins` (not in dotfiles) |
| sesh (pinned apps, session layout) | `sesh/.config/sesh/sesh.toml` |
| worktrunk (worktree path, copy hook) | `worktrunk/.config/worktrunk/config.toml` |
| `work`, `k9s-here`, `gs*` shortcuts, `XDG_CONFIG_HOME` | `fish/.config/fish/functions/*.fish`, `fish/.config/fish/config.fish` |
| gh-dash | `gh-dash/.config/gh-dash/config.yml` |
| git (shared) | `git/.gitconfig` (identity/credentials in `~/.gitconfig.local`, not committed) |
| lazygit | `lazygit/.config/lazygit/config.yml` |
| k9s | `k9s/.config/k9s/` (prod read-only lock lives in `~/Library/Application Support/k9s/clusters/…`) |
| nvim | `nvim/.config/nvim` (stowed to `~/.config/nvim`) — LSP + neotest for TS, Java, Python, Go, Rust |
| Claude agent-state hooks | `~/.claude/settings.json` (not in dotfiles yet). tmux-assistant-resurrect adds its own SessionStart/End hooks there |
| Agent alerts (Mac notification + ntfy push) | `tmux/.config/tmux/scripts/agent-notify` (run by `agent-state`); settings in `~/.config/agent-notify.conf` (not in dotfiles; example `tmux/.config/tmux/agent-notify.conf.example`) |
| peon-ping (sounds only, quiet in macOS Focus) | `~/.claude/hooks/peon-ping/config.json` (not in dotfiles): `desktop_notifications: false`, `focus_detect: true` |
| Review window (`C-Space R`) | `tmux/.config/tmux/scripts/review` (the reviewer prompt lives here); hunk-review skill in `~/.agents/skills/hunk-review` |
| Claude usage popup (`C-Space $`) | `tmux/.config/tmux/scripts/usage-pop` |
| Merge window (layout, `<leader>m…` keys, pink markers, delete-vs-edit) | `nvim/.config/nvim/lua/plugins/git.lua` |
| `conflict-done` | `fish/.config/fish/functions/conflict-done.fish` (fish functions must be allow-listed in `fish/.config/fish/.gitignore`) |

Adding an app to the picker: add a `[[session]]` (name = folder name, optional `alias`) to `sesh.toml`. Picker hides dotdirs, system dirs and repo subfolders (`blacklist`); `z` still knows them.
Adding a tmux action: define it once as a `command-alias` in `tmux.conf`, bind it with `-N "tag: what it does"` (so it shows in `C-Space K`), and add it to the right sub-menu in `menus.conf`.

---

## 7. Not done yet

- **Per-repo tool versions**: `mise` reports missing Java 17 / Node 22.23.1 in some repos.
- **Learn tmux** (step 15) and **second machine in one command** (step 16).
- **Clean restart test**: tmux 3.8 is running (restarted 2026-10-22, recovered by hand; see *Restart tmux*). The
  next plain `kill-server` → `tmux` should bring back nvim, `gh dash` and every Claude by itself. Not yet proven.
- **Parked**: a scratch shell that stays alive and can be resized (tmux-floax, tmux 3.8 floating panes, or the
  `notes-pop` pattern). Looked at 2026-10-20.

---

## 8. Work-specific files (not in the public repo)

Anything that names an employer's repos, clusters or tools lives in git-ignored files that the shared config
loads when they exist. A new machine copies the examples and fills them in.

| File (git-ignored) | Holds | Loaded by |
|---|---|---|
| `sesh/.config/sesh/work.toml` | pinned work repos (`[[session]]` blocks). **Must exist**: copy `work.toml.example` | `import` in `sesh.toml` |
| `gh-dash/.config/gh-dash/work.yml` | full gh-dash config + work repo section + `repoPaths` (needed for `T`) | `GH_DASH_CONFIG` in `work.fish` |
| `fish/.config/fish/conf.d/work.fish` | `K9S_HERE_CTX_NONPROD`, `K9S_HERE_CTX_PROD`, `K9S_HERE_LOGIN`, `GH_DASH_CONFIG` | fish at startup |
| `~/.config/agent-notify.conf` (outside the repo) | `machine` name in alerts, ntfy `ntfy_topic` (secret: anyone with it reads the alerts), idle/delay seconds. Copy `tmux/.config/tmux/agent-notify.conf.example` | `scripts/agent-notify` |
| `docs/wayfinder/`, `docs/work/` | planning maps and research notes | (reading only) |

Rule of thumb: before committing, `git grep -i <employer-name>` should return nothing.

