# Neovim config

LazyVim-based, rebuilt September 2026. The full reasoning lives in
`~/dotfiles/docs/wayfinder/nvim-2026/` — this file is the map you actually need day to day.

## Why it was rebuilt

The previous config had drifted 16 months behind LazyVim (14.15.0 while upstream was on 16.0.0),
frozen there by a Mason v1 version pin. Two symptoms followed: tools were silently wrong per project,
and the config had stopped being understandable. Both are addressed structurally, not by tidying.

## Layout

```
init.lua                     entry point
lazyvim.json                 which LazyVim extras are on (22 -> now 26; was 37)
lua/config/                  lazy.lua, options.lua, keymaps.lua, autocmds.lua
lua/plugins/                 one file per concern, each with a reason to exist
  ai.lua                     copilot-native + sidekick + claudecode, keymap collisions resolved
  colorscheme.lua            tokyonight-night (matches the Ghostty theme)
  git.lua                    diffview only; everything else is terminal-first
  lang-js.lua                denols, vtsls bundled TS, and the formatter stop_after_first fix
  mason.lua                  ensure_installed, so tools arrive in one pass
  test.lua                   neotest with jest and vitest scoped per package
  whichkey.lua               <leader>a description normalisation
lua/util/                    plain modules, no plugin wrapping
  js_test_runner.lua         decides jest vs vitest per package
  inspect_project.lua        <leader>ci -- what is nvim doing here
  typecheck.lua              <leader>ct -- whole-project tsc into quickfix
```

## The one command to remember

**`<leader>ci` — Inspect Project Setup.** When something behaves oddly in a particular repo, this
tells you which LSP attached and at which root, which formatter will run (and which merely could),
which linters are active, and whether this package is jest or vitest. It is the answer to "why is it
doing that", and it exists because the old config had no way to ask.

## Things that are deliberate, not accidental

- **`checker.enabled = false`.** Plugin updates are manual. The old config auto-checked with
  `notify = false`, which is precisely how it drifted 16 months without anyone noticing.
  Run `:Lazy sync` on purpose; `lazy-lock.json` is committed.
- **One picker: snacks.** The telescope extra is off; having both meant two pickers fighting over
  `<leader>f`.
- **No oxlint, no octo.nvim, no gh.nvim, no nxls, no tsc.nvim.** Each was considered and rejected
  with a reason recorded in its ticket.
- **`vim.o.autoread = true`** so files an agent edits refresh in the buffer.
- **`<leader>tg`, not `<leader>ta`, for source ↔ test.** `ta` is neotest Attach (LazyVim). The jump
  lives in `lua/config/keymaps.lua`.
- **vtsls uses its bundled TypeScript (`autoUseWorkspaceTsdk = false`, `lang-js.lua`).** TS ≥5.6
  keeps searching parent tsconfigs when the nearest one excludes a file, so a git-ignored root
  `tsconfig.json` (references every `tsconfig.spec.json`) gives spec files their vitest globals.
  Without it, `describe`/`it` show as unknown in experience-marketplace specs. Drop it once that
  repo goes solution-style.
- **vtsls, not tsc.** TypeScript 7 shipped but has no stable programmatic API until 7.1, so Svelte
  and Vue cannot use it yet.

## Coming from WebStorm

| WebStorm | here |
|---|---|
| Search Everywhere (⇧⇧) | `<leader><space>` or `<leader>ff` |
| Find in Path (⌘⇧F) | `<leader>/` or `<leader>sg` |
| Find word under cursor | `<leader>sw` |
| Recent Files (⌘E) | `<leader>fr` |
| Rerun last search | `<leader>sR` |
| Show Usages | `<leader>cS` |
| Run tests in file | `<leader>tt` · nearest `<leader>tr` · last `<leader>tl` |
| Debug test | `<leader>td` |
| Go to Test / Test Subject (⌘⇧T) | `<leader>tg` (source ↔ test; looks beside the file and in `spec/`, `specs/`, `__tests__/`) |
| Whole-project type errors | `<leader>ct` |
| VCS operations | `<leader>gg` (lazygit) |
| Merge conflicts (3-way) | `<leader>gm` (diffview) |
| Local history for a file | `<leader>gF` |

There are deliberately **no** ⇧⇧ / ⌘⇧F aliases: they need Ghostty keybind changes, terminal Neovim
cannot see ⌘ reliably, and two muscle memories are worse than one.

## AI

- Inline completion: Copilot via Neovim 0.12's native LSP inline completion. No copilot.lua.
- `<leader>a` splits in two: **`Agent:`** keys drive sidekick (any CLI agent — claude, codex, gemini),
  **`Claude:`** keys drive claudecode.nvim, which speaks Claude Code's real IDE protocol and so sees
  your selection and shows edits as native diffs (`<leader>ay` accept, `<leader>an` deny).
- Sidekick's file watcher is enabled for the whole session, not just while its own terminal is open,
  so agent edits land in your buffers immediately.

## Prerequisites not installed by Neovim

`deno` and `codex` are configured but not on PATH. Install them if you want those stacks.
