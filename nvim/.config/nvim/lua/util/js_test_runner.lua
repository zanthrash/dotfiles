--- Works out which JS test runner owns a file.
---
--- neotest's jest and vitest adapters both define `root` as "nearest directory
--- containing a package.json", with no reference to whether that package
--- actually uses their runner. Whichever adapter is registered first therefore
--- claims every package in the tree -- so in a repo where `mobile/` is jest and
--- `backend/` is vitest, one of them silently runs under the wrong adapter.
--- This module makes ownership explicit.
---
--- Resolution walks up from the file to the git root and returns the first
--- directory that declares a runner. That handles both layouts: packages that
--- declare their own runner (npm workspaces), and monorepos that declare it
--- only at the root (Nx/Turborepo).
local M = {}

local function read_json(path)
  local fd = io.open(path, "r")
  if not fd then
    return nil
  end
  local content = fd:read("*a")
  fd:close()
  local ok, decoded = pcall(vim.json.decode, content)
  return ok and decoded or nil
end

local function declares(pkg, dep)
  if not pkg then
    return false
  end
  for _, field in ipairs({ "dependencies", "devDependencies" }) do
    if pkg[field] and pkg[field][dep] then
      return true
    end
  end
  return false
end

local function globs(dir, patterns)
  for _, pattern in ipairs(patterns) do
    if vim.fn.glob(dir .. "/" .. pattern) ~= "" then
      return true
    end
  end
  return false
end

--- @param path string file or directory to resolve from
--- @return "jest"|"vitest"|nil runner, string|nil dir directory that decided it
function M.resolve(path)
  if path == nil or path == "" then
    return nil, nil
  end
  local dir = vim.fn.isdirectory(path) == 1 and path or vim.fn.fnamemodify(path, ":h")
  local stop = vim.fs.root(path, ".git") or vim.loop.os_homedir()

  while dir and #dir >= #stop do
    local pkg = read_json(dir .. "/package.json")

    if globs(dir, { "vitest.config.*", "vitest.workspace.*" }) or declares(pkg, "vitest") then
      return "vitest", dir
    end
    -- `pkg.jest` is an inline jest config, which is as good a declaration as a dep
    if globs(dir, { "jest.config.*" }) or declares(pkg, "jest") or (pkg and pkg.jest ~= nil) then
      return "jest", dir
    end

    local parent = vim.fn.fnamemodify(dir, ":h")
    if parent == dir then
      break
    end
    dir = parent
  end

  return nil, nil
end

--- Wraps a neotest adapter so it only claims directories whose resolved runner
--- is `runner`. Returning nil from `root` tells neotest "not mine".
--- @param adapter table neotest adapter
--- @param runner "jest"|"vitest"
function M.scope(adapter, runner)
  local original = adapter.root
  adapter.root = function(path)
    if M.resolve(path) ~= runner then
      return nil
    end
    return original(path)
  end
  return adapter
end

return M
