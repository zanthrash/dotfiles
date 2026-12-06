# Origin

Based on `mods/pr-panel` / `mods/pr-diff` and `lib/ui.js` from [allen-hsu/herdr-ranch](https://github.com/allen-hsu/herdr-ranch)
at commit b9c7fea, licensed under the Apache License 2.0 (see `LICENSE`). Not affiliated with or endorsed by that project.

## Changes (2026-12-06)

- Removed `requesters.js` and every code path that ran commands from `pr-panel.json`.
- `launch.js`: worktrees are created with worktrunk (`wt switch`, without `-y`) instead of `git worktree add` under `~/.herdr/worktrees`;
  a branch named `@` is rejected; the popup closes after an action starts.
- `main.js`: opens as a popup (`mod.json` overlay) with a fixed height; the Diff button closes it first.
- `mod.json`: overlay and palette entry added.
