-- Loaded on VeryLazy.
-- LazyVim defaults: https://github.com/LazyVim/LazyVim/blob/main/lua/lazyvim/config/keymaps.lua
-- Ported from the old config; the full taxonomy is ticket 08.

-- Split/pane nav + resize, shared with tmux via smart-splits (terminal-workflow ticket 04).
-- Resize is C-A-* because LazyVim owns <A-j>/<A-k> (move lines).
local ss = function(fn)
  return function() require("smart-splits")[fn]() end
end
for key, dir in pairs({ h = "left", j = "down", k = "up", l = "right" }) do
  vim.keymap.set("n", "<C-" .. key .. ">", ss("move_cursor_" .. dir), { desc = "Go to " .. dir .. " split/pane" })
  vim.keymap.set("n", "<C-A-" .. key .. ">", ss("resize_" .. dir), { desc = "Resize " .. dir })
end

vim.keymap.set("i", "jj", "<Esc>", { desc = "Normal Mode" })
vim.keymap.set("i", ";;", "<C-o>", { desc = "Normal Mode single operation" })

-- "Why is nvim doing that?" -- LSP roots, formatter, linters, test runner,
-- and any overrides for the current buffer. See lua/util/inspect_project.lua.
vim.keymap.set("n", "<leader>ci", function()
  require("util.inspect_project").show()
end, { desc = "Inspect Project Setup" })

-- Whole-project typecheck. The LSP only reports files you have open; this runs
-- tsc over the nearest tsconfig. See lua/util/typecheck.lua.
vim.keymap.set("n", "<leader>ct", function()
  require("util.typecheck").run()
end, { desc = "Typecheck Project (tsc)" })

-- Source <-> test jump. Tests may sit next to the source, in spec/, specs/, or __tests__/,
-- and one source can have several (foo.spec.ts, foo.edge-case.spec.ts).
local TEST_DIRS = { spec = true, specs = true, __tests__ = true }
local EXTS = { ".ts", ".tsx", ".js", ".jsx" }

local function is_test(path)
  return path:match("%.spec%.[jt]sx?$") or path:match("%.test%.[jt]sx?$")
end

local function find_tests(path)
  local dir, stem = vim.fs.dirname(path), vim.fs.basename(path):gsub("%.[jt]sx?$", "")
  local found = {}
  for _, d in ipairs({ dir, dir .. "/spec", dir .. "/specs", dir .. "/__tests__" }) do
    if vim.uv.fs_stat(d) then
      for name in vim.fs.dir(d) do
        if is_test(name) and (name:sub(1, #stem + 1) == stem .. ".") then
          table.insert(found, d .. "/" .. name)
        end
      end
    end
  end
  return found
end

-- foo.utils.edge-case.spec.ts -> tries foo.utils.edge-case, foo.utils, foo (longest wins)
local function find_source(path)
  local dir = vim.fs.dirname(path)
  if TEST_DIRS[vim.fs.basename(dir)] then
    dir = vim.fs.dirname(dir)
  end
  local stem = vim.fs.basename(path):gsub("%.spec%.[jt]sx?$", ""):gsub("%.test%.[jt]sx?$", "")
  while stem do
    for _, ext in ipairs(EXTS) do
      if vim.uv.fs_stat(dir .. "/" .. stem .. ext) then
        return { dir .. "/" .. stem .. ext }
      end
    end
    stem = stem:match("^(.+)%.[^.]+$")
  end
  return {}
end

-- <leader>ta is taken by neotest "Attach"
vim.keymap.set("n", "<leader>tg", function()
  local path = vim.api.nvim_buf_get_name(0)
  local found = is_test(path) and find_source(path) or find_tests(path)
  if #found == 0 then
    return vim.notify("No alternate file found", vim.log.levels.WARN)
  elseif #found == 1 then
    return vim.cmd.edit(vim.fn.fnameescape(found[1]))
  end
  vim.ui.select(found, {
    prompt = "Tests",
    format_item = function(p)
      return vim.fn.fnamemodify(p, ":.")
    end,
  }, function(choice)
    if choice then
      vim.cmd.edit(vim.fn.fnameescape(choice))
    end
  end)
end, { desc = "Alternate File (source <-> test)" })
