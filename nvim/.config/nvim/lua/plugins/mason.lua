-- Mason installs LSP servers on first *attach*, not on `:Lazy sync`. That bit
-- tickets 01, 02 and 06 -- vtsls, copilot-language-server, eslint-lsp, biome and
-- svelte-language-server each looked "broken" until installed by hand. Naming
-- them here means one install pass instead of five confusing ones.
return {
  {
    "mason-org/mason.nvim",
    opts = {
      ensure_installed = {
        "vtsls",                    -- TypeScript / JavaScript (ticket 02: not tsc until TS 7.1)
        "eslint-lsp",
        "biome",
        "svelte-language-server",
        "prettier",
        "copilot-language-server",  -- inline completion + sidekick NES (ticket 06)
        "js-debug-adapter",         -- <leader>td debug nearest test (ticket 04)
        "stylua",
        "shfmt",
        "rust-analyzer",            -- Homebrew rust ships no rust-analyzer; rustaceanvim finds this one
      },
    },
  },
}
