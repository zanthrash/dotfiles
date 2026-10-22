-- JS/TS stack. vtsls is the single TypeScript server: TypeScript 7 shipped, but
-- it has no stable programmatic API until 7.1, so Volar-based tooling (Svelte,
-- Vue, Astro) can't use it. Revisit `tsc` when 7.1 lands.
--
-- No oxlint. Its selling point is type-aware linting, which requires TS 7 in the
-- project -- exactly what Svelte can't have. Running it untyped alongside the
-- ESLint LSP and biome would be a third linter for no new coverage.

-- Prettier only runs where a prettier config actually exists. Without this,
-- prettier claims every JS/TS buffer and biome never gets a look in.
vim.g.lazyvim_prettier_needs_config = true

return {
  {
    "neovim/nvim-lspconfig",
    opts = {
      servers = {
        -- Deno and vtsls coexist with no custom root_dir: lspconfig ships
        -- mirrored "deepest root wins" logic in both, so whichever of
        -- deno.json / package.json is nearer the file claims the buffer and the
        -- other returns without attaching.
        denols = {},
        -- Use vtsls' bundled TypeScript, not the repo's. Old repo versions (5.5)
        -- crash on inlay hints for computed keys ("Unexpected node.
        -- ComputedPropertyName") and spam an error on every save. tsc/CI still
        -- use the repo's version, so real type errors are still caught there.
        vtsls = { settings = { vtsls = { autoUseWorkspaceTsdk = false } } },
      },
    },
  },

  {
    "stevearc/conform.nvim",
    optional = true,
    opts = function(_, opts)
      -- LazyVim sets no `stop_after_first`, so a filetype listing both prettier
      -- and biome-check runs BOTH, sequentially, on every save -- whichever
      -- finishes last wins. Any repo mid-migration with a .prettierrc and a
      -- biome.json hits this. Make the choice explicit instead: biome first
      -- (it's the faster, more opinionated one), prettier as fallback, exactly
      -- one of them runs.
      for ft, list in pairs(opts.formatters_by_ft or {}) do
        if type(list) == "table" and vim.tbl_contains(list, "biome-check") then
          local reordered = { "biome-check" }
          for _, f in ipairs(list) do
            if f ~= "biome-check" then
              table.insert(reordered, f)
            end
          end
          reordered.stop_after_first = true
          opts.formatters_by_ft[ft] = reordered
        end
      end
    end,
  },
}
