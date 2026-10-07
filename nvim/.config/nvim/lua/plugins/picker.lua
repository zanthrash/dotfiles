-- Picker + explorer: show dotfiles (.github, .env.example, .config/…), hide compiled output.
-- .git is already excluded by snacks. Git-ignored files (.env, node_modules, build/) stay hidden:
-- toggle with <a-i> in any picker, <a-h> for hidden. The explorer also always shows .env* files.
local exclude = {
  -- JVM
  "*.class", "*.jar", "*.war", "*.ear",
  -- native / python / misc binaries
  "*.o", "*.so", "*.dylib", "*.a", "*.pyc", "*.exe", "*.dll",
}

return {
  {
    "folke/snacks.nvim",
    opts = {
      picker = {
        sources = {
          files = { hidden = true, exclude = exclude },
          grep = { hidden = true, exclude = exclude },
          explorer = { hidden = true, exclude = vim.list_extend({ ".git", ".DS_Store" }, exclude), include = { ".env*" } },
        },
      },
    },
  },
}
