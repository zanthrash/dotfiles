-- TUIOS trial (docs/tuios-workflow.md): Ctrl-hjkl moves through nvim splits, then into the
-- next TUIOS pane. Only loads inside TUIOS; in tmux, smart-splits keeps these keys.
return {
  "Tim4c/tuios-nvim-navigator",
  cond = vim.env.TUIOS_PANE_ID ~= nil,
  lazy = false,
  config = function()
    -- After VeryLazy, so these win over smart-splits' <C-hjkl> from config/keymaps.lua.
    vim.api.nvim_create_autocmd("User", {
      pattern = "VeryLazy",
      once = true,
      callback = function()
        require("tuios-nvim-navigator").setup({
          keymaps = { left = "<C-h>", down = "<C-j>", up = "<C-k>", right = "<C-l>" },
        })
      end,
    })
  end,
}
