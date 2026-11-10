-- Test running. Both jest and vitest are first-class and selected per package;
-- see lua/util/js_test_runner.lua for why the adapters need scoping.
--
-- All keymaps come from LazyVim's test.core extra (<leader>t): tt run file,
-- tr run nearest, tl run last, ts summary, to output, tO panel, tw watch,
-- td debug nearest. Nothing is redefined here. Source <-> test jump is
-- <leader>tg in config/keymaps.lua (ta is neotest Attach).
return {
  {
    "nvim-neotest/neotest",
    dependencies = {
      "nvim-neotest/neotest-jest",
      "marilari88/neotest-vitest",
    },
    opts = function(_, opts)
      local scope = require("util.js_test_runner").scope
      opts.adapters = opts.adapters or {}
      table.insert(opts.adapters, scope(require("neotest-jest"), "jest"))
      table.insert(opts.adapters, scope(require("neotest-vitest"), "vitest"))
    end,
  },
}
