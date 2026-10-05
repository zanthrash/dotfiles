-- Git is terminal-first: lazygit for commits/rebase (<leader>gg, LazyVim core),
-- gitsigns for inline hunks, and snacks' gh-backed pickers for issues and PRs
-- (<leader>gi/gI/gp/gP). No octo.nvim, no gh.nvim -- both duplicate what the
-- terminal already does better, and gh.nvim drags in litee.
--
-- The one place the editor genuinely beats a TUI is 3-way conflict resolution,
-- which is all this file adds.
return {
  {
    "sindrets/diffview.nvim",
    cmd = { "DiffviewOpen", "DiffviewClose", "DiffviewFileHistory", "DiffviewRefresh" },
    opts = {
      enhanced_diff_hl = true,
      view = {
        merge_tool = {
          -- OURS | BASE | THEIRS across the top, RESULT below. The base pane is
          -- the bit WebStorm's merge dialog makes you dig for.
          layout = "diff4_mixed",
          disable_diagnostics = true, -- conflict markers are not syntax errors
          winbar_info = true,
        },
        file_history = { winbar_info = true },
      },
    },
    -- stylua: ignore
    keys = {
      { "<leader>gv", function()
          local lib = require("diffview.lib")
          if lib.get_current_view() then vim.cmd("DiffviewClose") else vim.cmd("DiffviewOpen") end
        end, desc = "Diffview Toggle" },
      { "<leader>gm", "<cmd>DiffviewOpen<cr>", desc = "Diffview Merge Conflicts" },
      { "<leader>gF", "<cmd>DiffviewFileHistory %<cr>", desc = "Diffview File History" },
    },
  },
}
