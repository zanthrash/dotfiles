# Mission: tmux for my multi-repo workflow

## Why
Drive ~10 apps, their worktrees and Claude agents from one Ghostty window without reaching for the mouse or losing track of what's running.

## Success looks like
- Run the daily loop in [docs/terminal-workflow.md](../../terminal-workflow.md) without the cheat sheet or the which-key menu
- Know where you are at a glance (session / window / pane) and get anywhere in ≤2 keys
- Change my own tmux config: add an action (alias + key + menu item) or a status module
- Recover when things go wrong: stuck pane, lost session, restore after a reboot (resurrect)

## Constraints
- ~10-minute lessons; each ends with a browser quiz + 3–5 keys to try in my real tmux; mixed review every few lessons
- My setup is already built (prefix `C-Space`, sesh, worktrees, which-key) — teach *that* setup, not stock tmux

## Out of scope
- Writing tmux plugins, tmuxinator, scripting tmux from other languages
