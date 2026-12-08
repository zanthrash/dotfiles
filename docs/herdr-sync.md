# Herdr across machines (work + personal)

One repo (`~/dotfiles`) is the source of truth. Three scripts in `herdr-setup/` do all the syncing:

| Command | Use it to |
|---|---|
| `herdr-setup/sync` | **Get** the other machine's changes (`git pull --rebase`, then `setup`). Run it when you sit down. |
| `herdr-setup/sync push ["message"]` | **Send** your changes (saves patches, commits only the Herdr files, pulls, pushes). Run it when you stand up. |
| `herdr-setup/sync status` | See what differs, both directions, and what `setup` would fix. |
| `herdr-setup/setup [--check\|--rebuild]` | Make this machine match the repo. `sync` calls it. `--check` only reports. `--rebuild` also resets the patched mods and `ranch.json` to the repo's version (live copies go to `~/.config/herdr-app/.dotfiles-backups/`). |
| `herdr-setup/save` | Re-make the patches from your live patched mods. `sync push` calls it. |

Tip: put `~/dotfiles/herdr-setup` on your PATH or add a fish alias (`alias hsync ~/dotfiles/herdr-setup/sync`).

## What lives where

There are three kinds of Herdr config, and each syncs differently.

**1. Tracked files and mods (the common case).** `keys.json`, `settings.json`, `AGENTS.local.md` and every mod folder in
`herdr/.config/herdr-app/mods/` are symlinks from `~/.config/herdr-app` into the repo. Edit them in place (or from the repo, same file);
there is nothing to "save". Just `sync push`. Mods: `agent-inspector`, `board-ranch`, `inspector-toggle`, `nav-*`, `nvim-panel`,
`pr-panel`, `pr-diff`, `worktree-creator`.

**2. Patched copies of Herdr's own mods** (`sheet-side-ranch`, `sheet-pane-zoom`). Herdr's shipped text is not stored in git, only a patch
(`herdr-setup/patches/*.patch`). Edit the live copy in `~/.config/herdr-app/mods/<name>/`, then `sync push` runs `save`, which re-makes
the patch. The other machine gets a rebuilt copy from `sync` (it is reported as differing; `setup --rebuild`, which `sync` suggests, applies it).

**3. The `ranch` layout.** Built from Herdr's `main.json` by `herdr-setup/ranch_layout.py` (renames the two mods, adds the inspector block).
To change the layout's structure, edit that script, then `setup --rebuild`. Changes made through the app's layout editor are not
captured; if you want one kept, port it into `ranch_layout.py`. Panel sizes and active tabs live in `layouts/.state/` and are per machine on purpose.

Per machine, never synced: Claude's `defaultToAgentsView` (`~/.claude.json`): it must be `false` or the Inspector stays empty (the terminal's `claude`
is then only a dashboard client with no `~/.claude/sessions/<pid>.json`; `setup --check` reports it; fix: `/config defaultToAgentsView=false`, then restart open claude panes), Herdr's `data/`, `layouts/.state`, `view.json`, `window.json`, `~/.config/herdr-app/worktree-creator.json`
(repo roots, node path), per-repo `.herdr-coordinator.toml`, `~/.claude/settings.json`.

## Daily loop

```sh
herdr-setup/sync                       # sit down: pull + make this machine match
# ... change things in Herdr / the mods / keys ...
herdr-setup/sync push "board: card tweak"   # stand up: save patches, commit, push
```

If you edited a mod and want to check first: `herdr-setup/sync status`.

Mods linked by symlink are **not** picked up live by an already-open block: switch layout away and back (`cmd-shift-l` twice). Edits to the
real folders (`sheet-side-ranch`) do reload.

## Recipes

**Add a new mod of my own.** Create it in `herdr/.config/herdr-app/mods/<name>/` in the repo (or build it live, then move the folder there).
Run `herdr-setup/setup` to link it. Herdr rewrites `gpui-kit.d.ts` and `jsconfig.json` inside each mod folder: add them to `.gitignore`
(see the existing entries) so they are not committed. Then `sync push`. On the other machine `sync` links it.

**Change a patched mod.** Edit `~/.config/herdr-app/mods/sheet-side-ranch/...` (or `sheet-pane-zoom`), try it, `sync push`.

**Pick up the other machine's patched-mod change.** `sync` reports `<mod> differs from <patch>`; run `herdr-setup/setup --rebuild`. If you also
had local edits there, run `herdr-setup/save` first on the machine where they matter, or lose them to the backup folder (they are still there).

**Herdr app updated.** Patches were made against 0.1.20. After an update run `herdr-setup/setup --check`. If a patch no longer applies the
script says so. Fix: `setup --rebuild` fails -> make the change by hand on the new shipped mod (see "Re-making a patch" below), then `save`.

**Set up a new Mac.**
1. Install Herdr, launch it once, quit it. `brew install worktrunk` (`wt`), have `node` and `python3`.
2. `git clone https://github.com/zanthrash/dotfiles ~/dotfiles && cd ~/dotfiles && stow herdr-core claude` (plus the other packages in the README).
3. In a `claude` session run `/config defaultToAgentsView=false` (the Inspector needs it). Then `~/dotfiles/herdr-setup/setup`. Fix any TODO lines, re-run until it ends with `done`.
4. Open Herdr, `cmd-shift-l` to the `ranch` layout.

**Re-making a patch from scratch** (after a Herdr update broke one): copy the new shipped mod (`mods/sheet-side`) to `mods/sheet-side-ranch`,
redo the edits (what they were is in the old patch under `herdr-setup/patches/` and in `AGENTS.local.md`), then `herdr-setup/save`.

## Conflicts and mistakes

- `sync` uses `git pull --rebase --autostash`. If a rebase stops on a conflict, resolve the file, `git rebase --continue`, run `herdr-setup/setup --check`.
  Patch files conflict easily if both machines edited the same mod: take one side, run `setup --rebuild`, redo the other edit, `save`.
- `settings.json` is rewritten by Herdr (key order and number formatting churn). Conflicts there: keep either side, Herdr rewrites it anyway.
- Nothing is ever deleted by these scripts: replaced live copies go to `~/.config/herdr-app/.dotfiles-backups/<name>.<timestamp>`.
- `sync push` only stages `herdr`, `herdr-setup`, `herdr-core`, `claude`, `ticket-lab` and the herdr docs. Other changes in the repo (nvim lockfile, etc.) are left alone.

## Why scripts and not `stow herdr`

`stow` would link the whole `~/.config/herdr-app` folder into the repo on a machine where it does not exist yet, and Herdr would write its
runtime data into git. Herdr owns that folder; we link only our files into it. `herdr-core` and `claude` are still stowed.
