local lazypath = vim.fn.stdpath("data") .. "/lazy/lazy.nvim"
if not (vim.uv or vim.loop).fs_stat(lazypath) then
  local out = vim.fn.system({
    "git", "clone", "--filter=blob:none", "--branch=stable",
    "https://github.com/folke/lazy.nvim.git", lazypath,
  })
  if vim.v.shell_error ~= 0 then
    vim.api.nvim_echo({ { "Failed to clone lazy.nvim:\n", "ErrorMsg" }, { out, "WarningMsg" } }, true, {})
    vim.fn.getchar()
    os.exit(1)
  end
end
vim.opt.rtp:prepend(lazypath)

require("lazy").setup({
  spec = {
    { "LazyVim/LazyVim", import = "lazyvim.plugins" },
    { import = "plugins" },
  },
  defaults = { lazy = false, version = false },
  rocks = { enabled = false }, -- nothing here needs luarocks; silences a health error
  install = { colorscheme = { "tokyonight", "habamax" } },
  -- Deliberate: no auto-update. `:Lazy sync` is an explicit act and the
  -- lockfile is committed. Auto-checking is what let the old config drift
  -- 16 months behind without anyone noticing. Revisit in ticket 11.
  checker = { enabled = false },
  performance = {
    rtp = {
      -- nb: no "tohtml" here -- in nvim 0.12 it is an opt package
      -- (`packadd nvim.tohtml`), so disabling it as an rtp plugin is a no-op.
      disabled_plugins = { "gzip", "tarPlugin", "tutor", "zipPlugin" },
    },
  },
})
