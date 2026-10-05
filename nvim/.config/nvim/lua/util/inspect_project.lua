--- "Why is nvim doing that?" for the current buffer.
---
--- The recurring failure mode in the old config was silent per-project
--- wrongness: the right tools attached to the wrong root, or the wrong tool
--- attached at all, with nothing on screen to say so. Sniffing beats declaring
--- only if you can ask what got sniffed -- this is that question.
local M = {}

local MARKERS = {
  { file = "nx.json", label = "Nx monorepo" },
  { file = "turbo.json", label = "Turborepo" },
  { file = "deno.json", label = "Deno" },
  { file = "deno.jsonc", label = "Deno" },
  { file = "bun.lock", label = "Bun" },
  { file = "bun.lockb", label = "Bun" },
  { file = "pnpm-workspace.yaml", label = "pnpm workspace" },
}

local LOCKFILES = { "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock" }

local function read_json(path)
  local fd = io.open(path, "r")
  if not fd then
    return nil
  end
  local raw = fd:read("*a")
  fd:close()
  -- tsconfig.json is routinely jsonc; strip line comments before decoding
  local ok, decoded = pcall(vim.json.decode, (raw:gsub("^%s*//[^\n]*", ""):gsub("\n%s*//[^\n]*", "")))
  return ok and decoded or nil
end

local function rel(path, root)
  if not path then
    return "-"
  end
  if not root then
    return path
  end
  local out = path:gsub("^" .. vim.pesc(root) .. "/?", "")
  return out ~= "" and out or "."
end

function M.collect(buf)
  buf = buf or vim.api.nvim_get_current_buf()
  local file = vim.api.nvim_buf_get_name(buf)
  local dir = file ~= "" and vim.fn.fnamemodify(file, ":h") or vim.uv.cwd()
  local git = vim.fs.root(dir, ".git")
  local r = { file = file, ft = vim.bo[buf].filetype, git = git }

  r.pkg = vim.fs.root(dir, "package.json")
  r.lockfile_root = vim.fs.root(dir, LOCKFILES)

  r.kinds = {}
  for _, m in ipairs(MARKERS) do
    local found = vim.fs.root(dir, m.file)
    if found then
      table.insert(r.kinds, ("%s (%s)"):format(m.label, rel(found, git) == "" and "." or rel(found, git)))
    end
  end

  r.clients = {}
  for _, c in ipairs(vim.lsp.get_clients({ bufnr = buf })) do
    table.insert(r.clients, { name = c.name, id = c.id, root = c.config.root_dir })
  end
  table.sort(r.clients, function(a, b)
    return a.name < b.name
  end)

  local ok_conform, conform = pcall(require, "conform")
  if ok_conform then
    r.fmt_run, r.fmt_avail = {}, {}
    for _, f in ipairs(conform.list_formatters_to_run(buf)) do
      table.insert(r.fmt_run, f.name)
    end
    for _, f in ipairs(conform.list_formatters(buf)) do
      table.insert(r.fmt_avail, f.name)
    end
  end

  local ok_lint, lint = pcall(require, "lint")
  r.linters = ok_lint and vim.deepcopy(lint.linters_by_ft[r.ft] or {}) or {}

  r.runner, r.runner_dir = require("util.js_test_runner").resolve(file)
  if r.runner then
    r.adapter = r.runner == "jest" and "neotest-jest" or "neotest-vitest"
    local bin = (r.pkg or "") .. "/node_modules/.bin/" .. r.runner
    if vim.fn.executable(bin) == 0 and r.lockfile_root then
      bin = r.lockfile_root .. "/node_modules/.bin/" .. r.runner
    end
    r.runner_bin = vim.fn.executable(bin) == 1 and bin or (r.runner .. " (not found in node_modules)")
  end

  r.overrides = {}
  for _, name in ipairs({ ".neoconf.json", ".nvim.lua" }) do
    local found = vim.fs.root(dir, name)
    if found then
      table.insert(r.overrides, rel(found .. "/" .. name, git))
    end
  end

  -- Bun's TS 6+ trap: without "types": ["bun"] the Bun global vanishes from the
  -- LSP with no error to explain it. Costs one file read to catch.
  r.warnings = {}
  if vim.fs.root(dir, { "bun.lock", "bun.lockb" }) then
    local tsroot = vim.fs.root(dir, "tsconfig.json")
    local ts = tsroot and read_json(tsroot .. "/tsconfig.json")
    local types = ts and ts.compilerOptions and ts.compilerOptions.types
    if not (types and vim.tbl_contains(types, "bun")) then
      table.insert(r.warnings, 'Bun project without `"types": ["bun"]` in tsconfig - the `Bun` global and `bun:*` modules will be invisible to the LSP.')
    end
  end
  if #r.fmt_run > 1 then
    table.insert(r.warnings, ("%d formatters will BOTH run (%s) - missing `stop_after_first`."):format(#r.fmt_run, table.concat(r.fmt_run, ", ")))
  end

  return r
end

function M.render(r)
  local g = r.git
  local l = {}
  local function add(s)
    table.insert(l, s or "")
  end

  add("# " .. (r.file ~= "" and rel(r.file, g) or "[no file]"))
  add()
  add("**filetype** `" .. (r.ft ~= "" and r.ft or "none") .. "`")
  add("**git root** `" .. (g or "-") .. "`")
  add("**package root** `" .. rel(r.pkg, g) .. "`" .. (r.pkg == g and " (= git root)" or ""))
  add("**lockfile root** `" .. rel(r.lockfile_root, g) .. "`  ← what the LSP uses")
  if #r.kinds > 0 then
    add("**detected** " .. table.concat(r.kinds, ", "))
  end

  add()
  add("## LSP")
  if #r.clients == 0 then
    add("- _none attached_")
  end
  for _, c in ipairs(r.clients) do
    add(("- `%s` #%d — root `%s`"):format(c.name, c.id, rel(c.root, g)))
  end

  add()
  add("## Format on save")
  add("- **will run:** " .. (#r.fmt_run > 0 and ("`" .. table.concat(r.fmt_run, "`, `") .. "`") or "_nothing_"))
  add("- available: " .. (#r.fmt_avail > 0 and ("`" .. table.concat(r.fmt_avail, "`, `") .. "`") or "_none_"))

  add()
  add("## Lint")
  add("- nvim-lint: " .. (#r.linters > 0 and ("`" .. table.concat(r.linters, "`, `") .. "`") or "_none for this filetype_"))
  local lsp_linters = {}
  for _, c in ipairs(r.clients) do
    if c.name == "eslint" or c.name == "biome" or c.name == "oxlint" then
      table.insert(lsp_linters, c.name)
    end
  end
  add("- via LSP: " .. (#lsp_linters > 0 and ("`" .. table.concat(lsp_linters, "`, `") .. "`") or "_none_"))

  add()
  add("## Tests")
  if r.runner then
    add(("- runner **%s**, decided at `%s`"):format(r.runner, rel(r.runner_dir, g)))
    add(("- adapter `%s`"):format(r.adapter))
    add(("- binary `%s`"):format(rel(r.runner_bin, g)))
  else
    add("- _no jest/vitest declared anywhere above this file_")
  end

  if #r.overrides > 0 then
    add()
    add("## Overrides")
    for _, o in ipairs(r.overrides) do
      add("- `" .. o .. "`")
    end
  end

  if #r.warnings > 0 then
    add()
    add("## ⚠ Warnings")
    for _, w in ipairs(r.warnings) do
      add("- " .. w)
    end
  end

  return l
end

function M.show()
  local lines = M.render(M.collect())
  Snacks.win({
    text = lines,
    bo = { filetype = "markdown" }, -- Snacks sets ft="snacks_win" otherwise
    width = 0.7,
    height = 0.8,
    border = "rounded",
    title = " Project Inspector ",
    title_pos = "center",
    wo = { wrap = true, conceallevel = 2, spell = false },
    keys = { q = "close" },
  })
end

return M
