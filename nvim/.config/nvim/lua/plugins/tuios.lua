-- TUIOS trial (docs/tuios-workflow.md): Ctrl-hjkl moves through nvim splits, then into the
-- next TUIOS pane. Only loads inside TUIOS; in tmux, smart-splits keeps these keys.
-- The plugin writes its OSC 7777 messages with io.stdout, which nvim >= 0.10 never shows the
-- terminal (the TUI is a separate process). So we send them with nvim_ui_send instead.
local function osc(cmd, val)
  vim.api.nvim_ui_send("\27]7777;tuios-nvim-navigator;" .. cmd .. ";" .. val .. "\7")
end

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
          on_boundary = function(dir) osc("focus", dir) end,
        })
        osc("state", "active")
        vim.api.nvim_create_autocmd({ "VimResume", "FocusGained" }, { callback = function() osc("state", "active") end })
        vim.api.nvim_create_autocmd("VimLeavePre", { callback = function() osc("state", "inactive") end })
      end,
    })
  end,
}
