# TUIOS trial

One-week trial of [TUIOS](https://github.com/Gaurav-Gosain/tuios) as a tmux replacement. tmux is untouched:
open a Ghostty window and type `tuios` to use it, or `tmux` to go back.

## Setup (once)
1. `brew install tuios` (0.11.1+), then `cd ~/dotfiles && stow tuios`.
2. Claude hooks (agent tracking): `tuios integration install claude-code --no-skill`.
   Adds hooks next to yours in `~/.claude/settings.json` (backup `.tuios.bak`); they do nothing outside TUIOS.
3. Start: `tuios`. First nvim inside TUIOS installs `tuios-nvim-navigator` (lazy.nvim).

## Keys (leader `C-Space`, same letters as tmux)
| Do | Keys |
|---|---|
| Next agent needing you | `a` (or `o`) |
| All agents (inbox, Enter jumps) | `A` (or `i`) |
| Go to anything (agent / session / pane) | `Space` |
| Sessions: pick / create (sesh list: `pd` `nn` `df`, zoxide) | `s` · built-in switcher `S` |
| New work: worktree + session | `N` · done (closes session + worktree) `X` |
| Review changes (built-in diff view) | `R` |
| gh-dash · k9s (pick dev/qa/prod) · lazygit | `g` · `k` · `G` |
| Notes (toggle, stays open) · quick todo | `j` · `J` |
| Claude usage · scratch shell | `$` · `*` |
| Copy: letter hints (SHIFT = copy + type) · vim copy mode | `f` · `[` |
| Split side by side · top/bottom · zoom | `\|` · `-` · `z` |
| New pane · detach · keys list · settings | `c` · `d` · `K` · `,` |
| Pane / nvim split nav (no leader) | `Ctrl-h/j/k/l` |
| Clear shell (Ctrl-l is nav) | `C-Space Ctrl-l` |
| Command palette (every action + the keys above) | `Ctrl+Shift+P` or `C-Space P` |
| Which-key | pause after `C-Space` |

Alerts: Ghostty shows a Mac banner when an agent needs you or finishes (TUIOS built-in).
Restart: layout, folders, scrollback come back and Claude resumes its chat. Shells are fresh; reopen nvim.

## Differences from tmux
- In TUIOS a "window" is a pane; a tmux window is a "workspace" (`opt+1..9`).
- No grouped popup submenus: popups are direct keys and in the palette.
- Session picker opens only the folder; sesh's tmux startup commands (nvim + Claude split) don't run.
- Not ported: hunk + adversarial reviewer (`R` is TUIOS's diff view), phone alerts, Slack popup, PR status in the bar.

## Scorecard (fill in after a week)
| Must-have | ✓ / ✗ | Notes |
|---|---|---|
| Agent tracking + desktop alerts | | |
| Restart / restore (Claude resumes) | | |
| Session picker | | |
| Vim navigation (nvim ↔ panes) | | |
| Notes / k9s / gh-dash | | |
| Copy out of a pane | | |
| Which-key / finding keys | | |
| Less config, nicer UI? | | |

## Undo
1. `tuios integration uninstall claude-code` (removes only TUIOS's hooks).
2. `cd ~/dotfiles && stow -D tuios && git rm -r tuios nvim/.config/nvim/lua/plugins/tuios.lua docs/tuios-workflow.md`.
3. Optional: `brew uninstall tuios`.

## Files
`tuios/.config/tuios/config.toml` (keys, theme, settings; fish sets `XDG_CONFIG_HOME`, so tuios reads `~/.config/tuios`, not Application Support) ·
`tuios/.config/tuios/scripts/sesh-pick` (leader `s`) · `nvim/.config/nvim/lua/plugins/tuios.lua` (navigator).
Popups `J` and `$` reuse `~/.config/tmux/scripts/notes-todo` and `usage-pop`.
