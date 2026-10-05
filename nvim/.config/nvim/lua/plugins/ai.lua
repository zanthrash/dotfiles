-- AI stack: Copilot for inline completion + NES, sidekick for CLI agents,
-- claudecode for Claude Code over its real IDE protocol.
--
-- Inline completion is `ai.copilot-native` -- Neovim 0.12's built-in LSP
-- inline completion, no copilot.lua. One less plugin, and it sidesteps the
-- overlap between copilot.lua's own `nes` option and sidekick's NES.
--
-- KEYMAP COLLISIONS: sidekick and claudecode both claim <leader>a and collide
-- on four keys -- aa, af, as, ad. sidekick keeps its defaults (it's the hub for
-- every CLI agent); claudecode moves to free two-key bindings rather than a
-- three-key subgroup, because diff accept/deny get pressed constantly while an
-- agent is working and shouldn't cost an extra keystroke.
return {
  {
    "coder/claudecode.nvim",
    -- Load at startup so the IDE server (and its ~/.claude/ide lockfile) is up before the
    -- Claude CLI in the tmux pane beside nvim runs `claude --ide` (terminal-workflow 13).
    event = "VeryLazy",
    -- stylua: ignore
    keys = {
      -- drop the four that collide with sidekick
      { "<leader>aa", false },
      { "<leader>ad", false },
      { "<leader>af", false },
      { "<leader>as", false, mode = { "n", "v" } },

      -- diff review: single mnemonic keys, y/n, pressed the most
      { "<leader>ay", "<cmd>ClaudeCodeDiffAccept<cr>", desc = "Claude: Accept Diff" },
      { "<leader>an", "<cmd>ClaudeCodeDiffDeny<cr>",   desc = "Claude: Deny Diff" },

      -- session + context
      { "<leader>aF", "<cmd>ClaudeCodeFocus<cr>",      desc = "Claude: Focus" },
      { "<leader>aS", "<cmd>ClaudeCodeSend<cr>", mode = "v", desc = "Claude: Send Selection" },
      { "<leader>aS", "<cmd>ClaudeCodeTreeAdd<cr>", desc = "Claude: Add File (tree)", ft = { "snacks_picker_list", "neo-tree", "oil", "minifiles" } },
    },
  },

  {
    "folke/sidekick.nvim",
    -- `cli.watch = true` is already sidekick's default, but it only takes effect
    -- while a *sidekick* CLI terminal is open (cli/terminal.lua enables the
    -- watcher on start and disables it on close). Claude runs through
    -- claudecode.nvim, not sidekick's terminal, so the watcher would never be on
    -- for the agent used most. Enable it for the whole session instead: libuv
    -- fs_event watchers on loaded buffers' dirs -> checktime, so any external
    -- edit lands in the buffer immediately. Pairs with vim.o.autoread.
    event = "VeryLazy",
    config = function(_, opts)
      require("sidekick").setup(opts)
      require("sidekick.cli.watch").enable()
    end,
  },
}
