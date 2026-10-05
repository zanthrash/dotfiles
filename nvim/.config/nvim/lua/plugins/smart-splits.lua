-- One set of keys across nvim splits and tmux panes (terminal-workflow ticket 04).
-- Keymaps live in config/keymaps.lua so they win over LazyVim's <C-h/j/k/l> defaults.
-- lazy = false: smart-splits must set tmux's @pane-is-vim at startup, or tmux steals the keys.
return {
  "mrjones2014/smart-splits.nvim",
  lazy = false,
  opts = { at_edge = "stop" },
}
