-- Markdown look & feel, everywhere (vault-specific bits live in notes.lua). Terminal-workflow 2026-10-08.
-- Already from LazyVim: wrap + spell + linebreak in markdown, conceallevel 2, <leader>uz zen,
-- <leader>um render toggle, marksman (detached inside the vault by notes.lua), prettier + markdownlint.

return {
  -- In-buffer rendering: raw text in insert mode (render-markdown default), rendered otherwise.
  {
    "MeanderingProgrammer/render-markdown.nvim",
    opts = function(_, opts)
      opts.heading = vim.tbl_extend("force", opts.heading or {}, {
        -- LazyVim empties these; bring back the default per-level icons
        icons = { "\u{F0CA1} ", "\u{F0CA3} ", "\u{F0CA5} ", "\u{F0CA7} ", "\u{F0CA9} ", "\u{F0CAB} " },
        width = "full", -- coloured bar across the window
        border = true, -- thin line above/below each heading
      })
      opts.code = vim.tbl_extend("force", opts.code or {}, { border = "thin", language_name = true })
      opts.completions = { lsp = { enabled = true } } -- checkbox + callout completion via blink
      opts.latex = { enabled = false } -- no math (skipped on purpose)
      -- callouts (> [!note]) and wiki links render by default
    end,
  },

  -- Images + mermaid inline (Ghostty via tmux passthrough). Needs magick, mmdc (Brewfile).
  {
    "folke/snacks.nvim",
    init = function()
      -- In tmux, snacks asks the terminal its name (XTVERSION) but tmux answers "tmux" itself, so
      -- Ghostty is never detected and images are disabled. Ask tmux what its clients are. All of them:
      -- nvim started in the notes popup sees the popup's nested client ("tmux-256color") as current.
      if vim.env.TMUX and not vim.env.SNACKS_GHOSTTY then
        local term = vim.fn.system({ "tmux", "list-clients", "-F", "#{client_termname}" })
        if term:find("ghostty") then vim.env.SNACKS_GHOSTTY = "true" end
      end
    end,
    opts = {
      image = { enabled = true, math = { enabled = false } },
    },
  },

  -- Browser preview: live-preview.nvim (maintained, no Node) replaces markdown-preview.nvim.
  { "iamcco/markdown-preview.nvim", enabled = false },
  {
    "brianhuster/live-preview.nvim",
    cmd = "LivePreview",
    opts = { picker = "snacks.picker" },
    keys = {
      { "<leader>cp", "<cmd>LivePreview start<cr>", ft = "markdown", desc = "Markdown Preview (browser)" },
      { "<leader>cP", "<cmd>LivePreview close<cr>", ft = "markdown", desc = "Markdown Preview Stop" },
    },
  },

  -- Grammar: harper (offline, fast), markdown only so it stays out of code.
  {
    "neovim/nvim-lspconfig",
    opts = {
      servers = {
        harper_ls = { filetypes = { "markdown" } },
      },
    },
  },

  { "mason-org/mason.nvim", opts = { ensure_installed = { "harper-ls" } } },

  -- Enter on "- item" / "1. item" continues the list (obsidian.nvim does the same in the vault).
  {
    "bullets-vim/bullets.vim",
    ft = "markdown",
    init = function()
      vim.g.bullets_enabled_file_types = { "markdown" }
      vim.g.bullets_set_mappings = 1
    end,
  },
}
