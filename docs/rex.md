# Rex (beta) setup

My TUIOS workflow ported to Rex. TUIOS still works side by side: `work` checks `$REX_SESSION` / `$TUIOS_SESSION`.

- Config: `rex/.config/rex/init.lua` (symlinked from `~/.config/rex`)
- Scripts: `rex/.config/rex/scripts/` (`sess`, `review`, `rex-state`, `claude-hook`)
- CLI: `~/.local/bin/rex` → the CLI inside `Rex Beta.app`

## Keys

Rex defaults are kept. Every workflow is a command-palette action: **shift+cmd+p**, then type a few letters.
The only non-default binding is `shift+enter` → `alt+enter` (newline in Claude), carried over from Ghostty.

## Workflow map

| Workflow | TUIOS | Rex |
|---|---|---|
| New unit of work | leader N | palette **Work: New…**: pick repo → base branch → type branch name → switches to the new session (tab `code` = nvim 60% \| claude 40%, tab `run` = shell) |
| Open branch / PR | leader O | **Work: Open Branch / PR…** (pick one of the repo's PRs or type a branch) |
| Finish work | leader X | **Work: Done**: lists loose work and asks first; removes the worktree, closes the session, lands in the repo's main session |
| Clean stale worktrees | leader C | **Work: Clean Stale Worktrees** (floating pane, same keep/remove/park prompts) |
| Agentic review | leader R | **Review: hunk + Adversarial Claude**: tab `review` in this session; `q` in hunk closes it |
| PR review | leader g, then `E` | **gh dash**: `dash` session; `E` on a PR opens tab `pr-<n>` in that session |
| PR + checks panel | leader F | **PR: This Branch + Checks** (floating) |
| Agent monitoring | leader a / A, dock pill | Built in: tab spinners and needs-you dots, **cmd+.** Activity sidebar, badges in **cmd+k**, macOS notifications. Fed by `claude-hook`. Also **Attention Board** (`board` session) |
| k9s | leader k | **K9s…**: pick dev / qa / prod (read-only), floating, in the focused pane's repo |
| Notes | leader j | **Notes: Today** (floating nvim on today's daily note) |
| Quick todo | leader J | **Notes: Quick Todo…** (type in the palette, nothing opens) |
| Slack | leader b | **Slack (slk)**: `slack` session |
| lazygit / Claude usage | leader G / $ | **Lazygit**, **Claude Usage** (floating) |
| Session picker | leader s | Rex default **cmd+k**; go to anything **cmd+p** |
| Pane navigation | ctrl+hjkl | Rex default **alt+cmd+arrows** |

Floating panes close when their program ends. **alt+cmd+m** minimizes one, **cmd+w** closes it.

Not ported: the TUIOS dock pills (PR badge, attention count). Rex has no custom status bar. Use the PR panel and board actions instead.

## Restore after restart or reboot

On its own, the Rex server keeps sessions, layouts and pane folders across a restart, but every pane comes back as a bare shell.
`rex-state` fills the gap:

- A login agent (`~/Library/LaunchAgents/dev.zanthrash.rex-state.plist`) runs `rex-state tick` at login and every 60 s.
- `tick` saves, for each pane, the command its shell was running (`~/.local/state/rex/snapshot.json`).
- When the server is new (restart or reboot), `tick` first types each saved command back into its pane.
  - Claude comes back as `claude <its flags> --resume <id>`. The id comes from `claude-hook start`, else `--continue`.
  - If the server lost a whole session, `tick` rebuilds it from the saved layout first.
- Panes that are already busy are left alone, so running restore twice is safe.

Commands:

- `rex-state restore`: relaunch by hand (also the palette action **Sessions: Relaunch Saved Programs**).
- `rex-state show`: print the saved snapshot.
- `rex-state install`: reinstall the login agent.

Log: `~/.local/state/rex/rex-state.log`.

Limits:

- Commands come back as typed, but anything chained after them does not. For example, the review tab's "close tab when hunk quits" is not restored.
- A `pr-<n>` review tab reruns the review from scratch. Its throwaway checkout is deleted when Claude stops.
- Floating panes are not saved.
- A session killed less than a minute before a restart can come back.

## Remote Control

It stays off. Palette actions switch sessions through the app itself.
Typed in a shell instead (`work new x`), the session is made and you switch with **cmd+k**.
