-- Java on top of LazyVim's lang.java extra (terminal-workflow ticket 02, part B).
--
-- jdtls itself needs Java 21+, but there is no global `java` on this machine and
-- repos pin their own JDK via mise (.tool-versions → 17). So: start jdtls with
-- mise's Java 21 explicitly, and tell it about every installed Temurin JDK so each
-- project builds against the version it asks for. Nothing global changes.
--
-- Tests go through neotest (neotest-java), not LazyVim's jdtls/DAP test keymaps,
-- so <leader>t* behaves the same in Java as in TS/Python/Go/Rust.
-- One-time after install: :NeotestJava setup  (downloads the JUnit console jar).

-- ponytail: assumes mise's default install dir; set JDTLS_JAVA_HOME to override.
-- Prefer Temurin, fall back to OpenJDK; real dirs only (mise also keeps short alias symlinks).
local installs = vim.env.HOME .. "/.local/share/mise/installs/java/"
local function jdk(major)
  for _, vendor in ipairs({ "temurin-", "openjdk-" }) do
    for _, dir in ipairs(vim.fn.glob(installs .. vendor .. major .. "*", false, true)) do
      if vim.fn.isdirectory(dir .. "/bin") == 1 and vim.fn.getftype(dir) ~= "link" then return dir end
    end
  end
end

local jdk21 = vim.env.JDTLS_JAVA_HOME or jdk(21)

local runtimes = {}
for _, major in ipairs({ 17, 21 }) do
  local home = jdk(major)
  if home then
    table.insert(runtimes, { name = "JavaSE-" .. major, path = home, default = major == 21 or nil })
  end
end

return {
  {
    "mfussenegger/nvim-jdtls",
    opts = function(_, opts)
      if jdk21 then
        vim.list_extend(opts.cmd, { "--java-executable", jdk21 .. "/bin/java" })
      end
      opts.test = false -- neotest-java owns <leader>t* in Java buffers
      opts.settings = vim.tbl_deep_extend("force", opts.settings or {}, {
        java = { configuration = { runtimes = runtimes } },
      })
    end,
  },

  {
    "nvim-neotest/neotest",
    dependencies = { "rcasia/neotest-java" },
    opts = function(_, opts)
      opts.adapters = opts.adapters or {}
      table.insert(opts.adapters, require("neotest-java")({}))
    end,
  },
}
