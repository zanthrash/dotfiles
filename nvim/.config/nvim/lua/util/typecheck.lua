--- Whole-project TypeScript diagnostics, the thing the LSP structurally cannot give you.
---
--- `vim.lsp.buf.workspace_diagnostics()` exists in nvim 0.12, but no TypeScript
--- server implements the server half -- TS 7's LSP advertises no
--- WorkspaceDiagnostics capability, and vtsls' `enableProjectDiagnostics` is a
--- non-functional setting inherited from the VS Code extension. So the only
--- honest answer is to run `tsc` and read its output.
---
--- No plugin: Neovim ships `compiler/tsc.vim` with the correct errorformat, so
--- this is a subprocess plus `setqflist`.
local M = {}

local function find_up(from, names)
  local found = vim.fs.find(names, { path = from, upward = true, type = "file" })[1]
  return found
end

--- Nearest tsconfig, i.e. the package you are actually in -- not the monorepo
--- root, whose tsconfig.base.json typically compiles nothing.
local function project_for(path)
  local dir = vim.fn.isdirectory(path) == 1 and path or vim.fn.fnamemodify(path, ":h")
  return find_up(dir, { "tsconfig.json" })
end

local function tsc_for(dir)
  local found = vim.fs.find(function(name, p)
    return name == "tsc" and p:match("node_modules/%.bin$")
  end, { path = dir, upward = true, type = "link", limit = 1 })[1]
    or vim.fs.find(function(name, p)
      return name == "tsc" and p:match("node_modules/%.bin$")
    end, { path = dir, upward = true, type = "file", limit = 1 })[1]
  return found
end

function M.run()
  local buf_path = vim.api.nvim_buf_get_name(0)
  if buf_path == "" then
    buf_path = vim.uv.cwd()
  end

  local tsconfig = project_for(buf_path)
  if not tsconfig then
    vim.notify("No tsconfig.json above this file", vim.log.levels.WARN, { title = "Typecheck" })
    return
  end
  local root = vim.fn.fnamemodify(tsconfig, ":h")
  local bin = tsc_for(root)
  local cmd = bin and { bin } or { "npx", "tsc" }
  vim.list_extend(cmd, { "--noEmit", "--pretty", "false", "-p", tsconfig })

  local short = vim.fn.fnamemodify(root, ":~:.")
  vim.notify("Typechecking " .. short .. " ...", vim.log.levels.INFO, { title = "Typecheck" })

  vim.system(cmd, { cwd = root, text = true }, function(res)
    vim.schedule(function()
      local output = (res.stdout or "") .. (res.stderr or "")
      local lines = vim.split(output, "\n", { trimempty = true })

      -- reuse the errorformat Neovim already ships in compiler/tsc.vim
      local efm = [[%f %#(%l\,%c): %trror TS%n: %m,%trror TS%n: %m,%-G%.%#]]
      vim.fn.setqflist({}, " ", {
        title = "tsc " .. short,
        lines = lines,
        efm = efm,
      })
      local items = vim.fn.getqflist()
      local n = 0
      for _, it in ipairs(items) do
        if it.valid == 1 then
          n = n + 1
        end
      end

      if n == 0 then
        vim.notify(("%s: no type errors"):format(short), vim.log.levels.INFO, { title = "Typecheck" })
        pcall(vim.cmd.cclose)
        if package.loaded["trouble"] then
          pcall(function()
            require("trouble").close("qflist")
          end)
        end
        return
      end

      vim.notify(("%s: %d type error%s"):format(short, n, n == 1 and "" or "s"), vim.log.levels.ERROR, { title = "Typecheck" })
      if package.loaded["trouble"] then
        require("trouble").open({ mode = "qflist", focus = false })
      else
        vim.cmd("copen")
      end
    end)
  end)
end

return M
