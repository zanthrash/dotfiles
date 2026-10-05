-- tokyonight-night, chosen from a rendered matrix of six candidates (ticket 09).
-- The deciding factor was coherence rather than taste: Ghostty is themed
-- tokyonight, so lazygit, gh, starship and every other TUI already render in
-- this palette. The old config's carbonfox (#161616) left the editor visually
-- detached from the terminal it lives in.
return {
  { "folke/tokyonight.nvim", lazy = false, priority = 1000, opts = { style = "night" } },
  { "LazyVim/LazyVim", opts = { colorscheme = "tokyonight-night" } },
}
