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

## Third-party mods

Audited, not installed (see `~/dotfiles/docs/herdr-coordinator.md`): herdr-ranch (allen-hsu). Candidate to stage in isolation: its
`pr-panel` + `pr-diff`. Skip `usage-bar`, `accounts`, `space-folders`. Read source before installing anything that execs.
