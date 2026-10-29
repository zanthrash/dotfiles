# dotfiles

My macOS terminal setup for coding alongside AI agents: **Ghostty → fish → tmux**, with one tmux session per
branch (git worktrees), Claude Code next to **LazyVim**, PR and CI status in the status bar, and k9s, gh-dash,
lazygit, notes, Slack and a file manager each one key away.

```
Ghostty
└── tmux  (prefix C-Space · C-Space Space = menu · C-Space K = my keys)
    ├── session per repo / branch        C-Space s pick · N new work · O open branch · X finish
    │   ├── window "code": nvim | claude  Ctrl+h/j/k/l moves between them
    │   └── window "shell"
    ├── session "dash"   gh-dash          C-Space g
    ├── session "notes"  Obsidian vault   C-Space j (popup)
    └── session "slack"  slk              C-Space b (popup)
status bar: windows · 󰚩 N waiting (agents) · N todo · branch · PR checks · PROD warning · clock
```

**How to use it day to day:** [docs/terminal-workflow.md](docs/terminal-workflow.md) (the guide and cheat sheets).
**Windows (AeroSpace, Hyper key):** [docs/window-manager.md](docs/window-manager.md).
**Learning tmux from zero:** [docs/learn/tmux/lessons](docs/learn/tmux/lessons) (9 short lessons) and the
[one-page reference](docs/learn/tmux/reference/layers-and-moves.html).

---

## What's in here

Each top-level folder is a [GNU Stow](https://www.gnu.org/software/stow/) package: its contents mirror `~`.

| Package | Links to | What it is |
|---|---|---|
| `fish` | `~/.config/fish` | shell config, `work` / `k9s-here` / `gs*` functions, plugin list (`fish_plugins`) |
| `ghostty` | `~/.config/ghostty` | terminal |
| `git` | `~/.gitconfig` | shared git config (identity goes in `~/.gitconfig.local`) |
| `gh-dash` | `~/.config/gh-dash` | PR dashboard (`C-Space g`; `T` work on a PR, `E` Claude review) |
| `k9s` | `~/.config/k9s` | Kubernetes TUI (`C-Space k`) |
| `lazygit` | `~/.config/lazygit` | git TUI (`C-Space G`, `<leader>gg`) |
| `nvim` | `~/.config/nvim` | LazyVim + LSPs, tests, markdown rendering, Obsidian notes |
| `sesh` | `~/.config/sesh` | session picker: pinned repos and layouts |
| `starship` | `~/.config/starship.toml` | prompt |
| `tmux` | `~/.config/tmux` | `tmux.conf` (keys), `theme.conf` (look), `menus.conf` (which-key menu), `scripts/` (status items, popups, agent tracking) |
| `tuios` | `~/Library/Application Support/tuios`, `~/.config/tuios` | trial tmux replacement: `config.toml`, `scripts/sesh-pick`. See [docs/tuios-workflow.md](docs/tuios-workflow.md) |
| `worktrunk` | `~/.config/worktrunk` | `wt`: one worktree per branch, ignored files copied as APFS clones |
| `herdr` | `~/.config/herdr-app` | Herdr app: keys, settings, mods (nvim panel, pane nav, Board, PR panel, Inspector, worktree creator), `AGENTS.local.md`. **Not stowed**: run `herdr-setup/setup` (below) |
| `herdr-core` | `~/.config/herdr-core` | `hc` role templates for the coordinator pattern: `implementer`, `implementer-auto`, `reviewer`, `reviewer-codex` ([analysis](docs/herdr-coordinator.md)) |
| `claude` | `~/.claude` | Claude Code skills kept in git (`herdr-coordinator`); `settings.json` is not stowed |
| `aerospace` | `~/.config/aerospace` | tiling window manager: Hyper keys, workspaces, app rules ([guide](docs/window-manager.md)) |
| `karabiner` | `~/.config/karabiner` | right ⌘ = Hyper; Caps Lock = Control, Esc when tapped (built-in keyboard only) |
| `zellij` | (not stowed) | old config, kept for reference; not used by this setup |

Also: `Brewfile` (everything Homebrew installs) and `docs/` (guide, tmux lessons).

### Herdr

Herdr is the desktop app I use for terminals and agents alongside the tmux setup; its config lives in the
`herdr` package but is linked by a script, not stow (stow would fold the whole app folder into this repo). On a new Mac:
install Herdr, launch it once, quit it, then `~/dotfiles/herdr-setup/setup` (add `--check` to only report; safe to re-run).
It links keys/settings/mods and rebuilds the `ranch` layout and its two patched mods from `herdr-setup/patches/`.
After that, `herdr-setup/sync` (pull) and `herdr-setup/sync push` keep two machines in step: [docs/herdr-sync.md](docs/herdr-sync.md).

**One space per git worktree.** Worktrees are made by `wt` at `<repo parent>/.worktrees/<repo>.<branch>` (e.g. `~/work/.worktrees/...`; `~/.worktrees/` for this repo), not by Herdr's
"New worktree" dialog. `hwork new|open <branch>` (`fish/.config/fish/functions/hwork.fish`) creates or reuses the worktree and
creates the Herdr space together.

| Keys | Does |
|---|---|
| `cmd-n` · `cmd-alt-[` / `cmd-alt-]` · `ctrl-1`…`9` | new space · prev / next space · jump to space |
| `cmd-t` · `cmd-w` · `ctrl-tab` · `cmd-1`…`9` | new tab · close tab · next tab · jump to tab |
| `cmd-[` / `cmd-]` | prev / next agent |
| `cmd-d` · `cmd-shift-d` · `cmd-shift-enter` | split right · split down · zoom pane |
| `ctrl-h/j/k/l` | move between panes (seamless with nvim) |
| `cmd-g` | navigation mode (vim keys: move, swap, resize) |
| `cmd-alt-←↑↓→` | move pane focus; with `shift`, swap panes |
| `cmd-e` | nvim panel |

**Coordinator pattern.** A coordinator agent fans one task list out to implementer agents, one worktree and space each.

- Skill: `herdr-coordinator` (in the `claude` package). Role templates (`templates/`), per-role settings (`roles/`) and the `hcx` driver CLI (`bin/`) live in `herdr-core`.
- Each task gets a mode: `strict` (plan first, wait for approval), `normal` (implement, review, stop at local
  commits) or `auto` (as normal, then push a draft PR; personal repos only).
- A separate reviewer agent attacks the change before anything is pushed; the implementer fixes or pushes back.

Details: [docs/herdr-coordinator.md](docs/herdr-coordinator.md). Day-to-day usage: [docs/herdr-playbook.md](docs/herdr-playbook.md).

---

## Tools and apps this setup needs

Everything marked **brew** is in the [Brewfile](Brewfile).

| Tool | Used for | Install |
|---|---|---|
| [Ghostty](https://ghostty.org) | terminal | brew (cask) |
| [fish](https://fishshell.com) + [fisher](https://github.com/jorgebucaran/fisher) | shell + its plugins | brew |
| [starship](https://starship.rs) | prompt | brew |
| [atuin](https://atuin.sh) | shell history search | brew |
| [zoxide](https://github.com/ajeetdsouza/zoxide) | smart `cd` | brew |
| [GNU Stow](https://www.gnu.org/software/stow/) | links these files into `~` | brew |
| JetBrains Mono Nerd Font, Maple Mono | fonts (icons in the bar and nvim) | brew (cask) |
| [tmux](https://github.com/tmux/tmux) 3.7+ | multiplexer | brew |
| [tpack](https://github.com/tmuxpack/tpack) | tmux plugins: resurrect, continuum, extrakto, [tmux-assistant-resurrect](https://github.com/timvw/tmux-assistant-resurrect) (each Claude resumes its own chat) | brew |
| [tmux-fingers](https://github.com/Morantron/tmux-fingers) | letter-hint copy (`C-Space f`) | brew |
| [hunk](https://hunk.dev) 0.24+ | diff review with agent notes (`C-Space R`, `d` in `C-Space A`) + its `hunk-review` Claude skill | brew (`homebrew/core/hunk`; not the old `modem-dev/tap`), then `npx skills add modem-dev/hunk -g --skill hunk-review` |
| [terminal-notifier](https://github.com/julienXX/terminal-notifier) + [ntfy](https://ntfy.sh) app | Mac / phone alerts when a Claude needs you | brew / App Store |
| [ccusage](https://github.com/ccusage/ccusage) | Claude usage (`C-Space $`) | none: runs via `bunx` |
| [sesh](https://github.com/joshmedeski/sesh) | session picker (`C-Space s`) | brew |
| [fzf](https://github.com/junegunn/fzf) | pickers (sesh, agent list, extrakto) | brew |
| [worktrunk](https://worktrunk.dev) (`wt`) | worktrees (`C-Space N/O/X`) | brew |
| [lazygit](https://github.com/jesseduffield/lazygit) + [delta](https://github.com/dandavison/delta) | git UI, diffs | brew |
| [superfile](https://superfile.dev) (`spf`) | file manager (`C-Space e`) | brew |
| [Neovim](https://neovim.io) + [ripgrep](https://github.com/BurntSushi/ripgrep) + [fd](https://github.com/sharkdp/fd) | editor, search | brew |
| [mermaid-cli](https://github.com/mermaid-js/mermaid-cli), [ImageMagick](https://imagemagick.org), [pngpaste](https://github.com/jcsalterego/pngpaste) | diagrams and images in nvim, image paste into notes | brew |
| [Obsidian](https://obsidian.md) | notes vault `~/Notes` (also edited from nvim) | brew (cask) |
| [GitHub CLI](https://cli.github.com) | PRs, CI status | brew |
| [gh-dash](https://github.com/dlvhdr/gh-dash), [gh-stack](https://github.com/github/gh-stack) | PR dashboard, stacked PRs | `gh extension install` (below) |
| [kubectl](https://kubernetes.io/docs/reference/kubectl/) + [k9s](https://k9scli.io) | clusters (`C-Space k`) | brew |
| your cloud's CLI (e.g. gcloud) | cluster login for k9s | per provider |
| [mise](https://mise.jdx.dev), [fnm](https://github.com/Schniz/fnm), pnpm, jq | tool versions, Node, scripts | brew |
| [Claude Code](https://docs.claude.com/en/docs/claude-code/overview) (`claude`) | the agent beside nvim | install script (below) |
| [slk](https://github.com/gammons/slk) | Slack TUI (`C-Space b`) | release binary (below) |
| [AeroSpace](https://github.com/nikitabobko/AeroSpace) + [JankyBorders](https://github.com/FelixKratz/JankyBorders) | tiling windows, workspaces, focus border | brew (cask / tap) |
| [Karabiner-Elements](https://karabiner-elements.pqrs.org) | right ⌘ = Hyper, Caps Lock = Control/Esc on the MBP keyboard | brew (cask) |

---

## New machine setup

### 1. Homebrew and this repo

```bash
xcode-select --install
```

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

```bash
git clone https://github.com/zanthrash/dotfiles.git ~/dotfiles
```

### 2. Install the tools

```bash
brew bundle --file ~/dotfiles/Brewfile
```

Not in Homebrew:

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

```bash
gh auth login && gh extension install dlvhdr/gh-dash github/gh-stack
```

slk: download `slk_<version>_darwin_arm64.tar.gz` from [its releases page](https://github.com/gammons/slk/releases),
unpack it, and move `slk` to `/usr/local/bin/`. Run `slk` once to sign in.

### 3. Link the config with stow

Stow refuses to overwrite real files. Move any existing configs out of the way first (e.g. `~/.config/fish`,
`~/.config/nvim`, `~/.gitconfig`). A dry run shows conflicts without changing anything:

```bash
cd ~/dotfiles && stow -nv fish ghostty git gh-dash k9s lazygit nvim sesh starship tmux worktrunk aerospace karabiner herdr-core claude
```

Then for real:

```bash
cd ~/dotfiles && stow fish ghostty git gh-dash k9s lazygit nvim sesh starship tmux worktrunk aerospace karabiner herdr-core claude
```

Later, after adding a new file to a package, run `stow -R <package>` to re-link it. To remove a package's links:
`stow -D <package>`.

Then do the one-time macOS steps for the window manager (permissions, Mission Control settings, display
arrangement): [docs/window-manager.md](docs/window-manager.md#4-one-time-macos-setup-each-mac).

### 4. Make fish the login shell

```bash
echo /opt/homebrew/bin/fish | sudo tee -a /etc/shells && chsh -s /opt/homebrew/bin/fish
```

Open a new Ghostty window, then install the fish plugins and a Node version:

```bash
fisher update
```

```bash
fnm install --lts
```

fish sets `XDG_CONFIG_HOME=~/.config`, so lazygit and k9s read their stowed config instead of `~/Library/Application Support`.

### 5. Machine-local files (never committed)

| File | What to put in it |
|---|---|
| `~/.gitconfig.local` | `[user]` name + email, credential helper |
| `sesh/.config/sesh/work.toml` | **must exist** (sesh fails without it): `cp sesh/.config/sesh/work.toml.example sesh/.config/sesh/work.toml`, then add your repos |
| `fish/.config/fish/conf.d/work.fish` | `K9S_HERE_CTX_NONPROD`, `K9S_HERE_CTX_PROD`, `K9S_HERE_LOGIN`, `GH_DASH_CONFIG` |
| `gh-dash/.config/gh-dash/work.yml` | your gh-dash sections and `repoPaths` (needed for `T` and `E`) |
| `~/.config/agent-notify.conf` | alert settings: `machine` name, ntfy topic (secret). `cp tmux/.config/tmux/agent-notify.conf.example ~/.config/agent-notify.conf`, make a topic, subscribe to it in the ntfy app |

These three repo files are git-ignored. The guide's ["Work-specific files"](docs/terminal-workflow.md#8-work-specific-files-not-in-the-public-repo) section explains each.

### 6. First start

1. **tmux:** run `tmux`, then press `C-Space I` to install plugins (resurrect, continuum, extrakto, assistant-resurrect).
   assistant-resurrect adds its own SessionStart/SessionEnd hooks to `~/.claude/settings.json`.
   **Alerts:** allow *terminal-notifier* in System Settings → Notifications, and in Claude `/config` set
   notifications off (our alert replaces it). `peon notifications off` keeps peon-ping to sounds only; in its config set `"focus_detect": true, "focus_detect_mode": "sound"` (quiet during macOS Focus; needs peon-ping 2.37+).
2. **nvim:** run `nvim`. Plugins, language servers and parsers install themselves; wait for it to finish, then
   run `:checkhealth snacks` (images and mermaid) once.
3. **Notes:** the Obsidian vault lives at `~/Notes` (not in this repo). It needs `daily/` and
   `templates/daily.md`. Sync or copy it over.
4. **k9s prod lock:** for each prod context, set `readOnly: true` in its k9s cluster config
   (`~/Library/Application Support/k9s/clusters/<cluster>/<context>/config.yaml`). The `C-Space k` popup also
   opens prod with `--readonly`, so it's locked twice.

### 7. Claude Code hooks (agent waiting count, `C-Space a` / `A`)

tmux learns which Claude is waiting from Claude Code hooks. Add these to `~/.claude/settings.json` (merge into
any existing `"hooks"`):

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "async": true, "command": "~/.config/tmux/scripts/agent-state working" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "async": true, "command": "~/.config/tmux/scripts/agent-state working" }] }],
    "PreToolUse":       [{ "matcher": "AskUserQuestion|ExitPlanMode",
                           "hooks": [{ "type": "command", "async": true, "command": "~/.config/tmux/scripts/agent-state waiting" }] }],
    "Notification":     [{ "matcher": "permission_prompt|elicitation_dialog",
                           "hooks": [{ "type": "command", "async": true, "command": "~/.config/tmux/scripts/agent-state waiting" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "async": true, "command": "~/.config/tmux/scripts/agent-state done" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "async": true, "command": "~/.config/tmux/scripts/agent-state clear" }] }]
  }
}
```

The gh-dash `E` review runs a `/pr-review` Claude skill that lives in `~/.claude/skills/pr-review/` (not in
this repo yet). Copy it from the old machine.

### 8. Check it works

- [ ] `tmux source-file -n ~/.config/tmux/*.conf` prints nothing (config is valid).
- [ ] `C-Space s` lists your repos, and `C-Space N` makes a branch, worktree and session.
- [ ] Ask Claude something in a pane: the window gets a green `✓` when it finishes, an orange `●` (and `󰚩 1 waiting`) when it asks permission.
- [ ] `C-Space g` shows your PRs, `C-Space k` opens k9s, `C-Space j` opens today's note, `C-Space b` opens Slack.
- [ ] In nvim, a markdown file with a mermaid block shows the diagram.
- [ ] Alerts: `tmux set -p @agent waiting; ~/.config/tmux/scripts/agent-notify waiting "$TMUX_PANE"` shows a Mac
      notification (click → back to the pane); leave the Mac idle ~2.5 min → phone push. Then
      `tmux set -pu @agent; ~/.config/tmux/scripts/agent-notify working "$TMUX_PANE"`.
- [ ] `C-Space R` in a repo with changes opens hunk + a reviewer Claude; `C-Space $` shows usage; `C-Space f` shows letter hints.
- [ ] Merge window: in a repo with a conflict, `<leader>gm` shows LEFT │ RESULT │ RIGHT with pink markers; `conflict-done` runs.
- [ ] Restart: `C-Space C-s`, `tmux kill-server`, `tmux` → nvim and each Claude (own chat) come back. If not, see the guide's *Restart tmux* section.

---

## Keeping this repo public-safe

Anything naming an employer's repos, clusters or tools goes in the git-ignored work files above, never in shared
config. Before committing, `git grep -i <employer-name>` should return nothing.
