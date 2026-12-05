-- One set of keys across nvim splits and tmux panes (terminal-workflow ticket 04).
-- Keymaps live in config/keymaps.lua so they win over LazyVim's <C-h/j/k/l> defaults.
-- lazy = false: smart-splits must set tmux's @pane-is-vim at startup, or tmux steals the keys.
return {
  "mrjones2014/smart-splits.nvim",
  lazy = false,
  -- v3 (2026-10) moved tmux support into a separate backend plugin; stay on v2 until that's set up.
  tag = "v2.1.1-final",
  opts = {
    -- At nvim's last split: inside the Herdr app (HC_TERMINAL_ID), hand the move to Herdr's pane.go;
    -- anywhere else (tmux handles it via the mux backend, plain terminals) stop.
    at_edge = function(ctx)
      if vim.env.HC_TERMINAL_ID and not vim.env.TMUX then
        vim.system({ "herdr-app", "do", "pane.go", "--direction", ctx.direction }, { detach = true })
      end
    end,
  },
}
