-- WhichKey taxonomy. This is the cure for "I no longer know what my config
-- does": if every key is discoverable from inside nvim, none of it has to be
-- remembered.
--
-- LazyVim already registers 17 groups centrally and every mapping here carries
-- a description (audited: 196 normal-mode leader maps, 0 missing desc). So this
-- file does not re-declare the taxonomy -- it fixes the one part that reads
-- badly, and leaves the rest alone.
--
-- The problem it fixes: <leader>a holds two different tools whose authors named
-- things independently, so the menu read as an unsorted pile --
-- "Sidekick Toggle CLI", "Toggle Claude", "Add current buffer", "Send File".
-- Prefixing by tool makes the popup scannable at a glance, and `desc` entries
-- in a which-key spec override the display without touching the keymaps
-- themselves (LazyVim uses the same trick for `gx`).
return {
  {
    "folke/which-key.nvim",
    opts = {
      spec = {
        {
          mode = { "n", "x" },
          { "<leader>a", group = "ai" },

          -- sidekick: the multi-agent CLI hub
          { "<leader>aa", desc = "Agent: Toggle CLI" },
          { "<leader>as", desc = "Agent: Select CLI" },
          { "<leader>ad", desc = "Agent: Detach Session" },
          { "<leader>ap", desc = "Agent: Prompt Library" },
          { "<leader>at", desc = "Agent: Send This" },
          { "<leader>af", desc = "Agent: Send File" },
          { "<leader>av", desc = "Agent: Send Selection" },

          -- claudecode: Claude over the IDE protocol
          { "<leader>ac", desc = "Claude: Toggle" },
          { "<leader>aC", desc = "Claude: Continue" },
          { "<leader>ar", desc = "Claude: Resume" },
          { "<leader>ab", desc = "Claude: Add Buffer" },
        },
      },
    },
  },
}
