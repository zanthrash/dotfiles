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
