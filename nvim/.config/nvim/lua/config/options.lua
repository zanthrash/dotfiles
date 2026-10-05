-- Loaded before lazy.nvim starts.
-- LazyVim defaults: https://github.com/LazyVim/LazyVim/blob/main/lua/lazyvim/config/options.lua

-- Required for agent-edited files to reload. LazyVim's checktime autocmd only
-- fires on FocusGained/TermClose; sidekick's fs watchers (ticket 06) do the
-- rest, but checktime only reloads a buffer when autoread is set.
vim.o.autoread = true
