-- Git is terminal-first: lazygit for commits/rebase (<leader>gg, LazyVim core),
-- gitsigns for inline hunks, and snacks' gh-backed pickers for issues and PRs
-- (<leader>gi/gI/gp/gP). No octo.nvim, no gh.nvim -- both duplicate what the
-- terminal already does better, and gh.nvim drags in litee.
--
-- The one place the editor genuinely beats a TUI is 3-way conflict resolution,
-- which is all this file adds. WebStorm-style: LEFT = ours | MIDDLE = result |
-- RIGHT = theirs. Merge keys live under <leader>m by SIDE, not by ours/theirs,
-- because "ours" flips between merge, rebase and stash; left/right never does.
-- (diffview's <leader>c* defaults are off: they collide with LazyVim code actions.)

local ns = vim.api.nvim_create_namespace("merge_sections")

-- RESULT pane: loud marker lines, tinted ours/theirs blocks, dimmed base block.
local function paint(buf)
  vim.api.nvim_buf_clear_namespace(buf, ns, 0, -1)
  local section
  for i, line in ipairs(vim.api.nvim_buf_get_lines(buf, 0, -1, false)) do
    local m = line:sub(1, 7)
    local hl
    if m == "<<<<<<<" then hl, section = "MergeMarker", "MergeOurs"
    elseif m == "|||||||" then hl, section = "MergeMarker", "MergeBase"
    elseif m == "=======" and section then hl, section = "MergeMarker", "MergeTheirs"
    elseif m == ">>>>>>>" then hl, section = "MergeMarker", nil
    else hl = section end
    if hl then
      local mark = { end_row = i, hl_group = hl, hl_eol = true, priority = 10000 }
      -- Marker text: overlay it, or the diff/syntax colors under it win over hl_group.
      if hl == "MergeMarker" then mark.virt_text, mark.virt_text_pos = { { line, hl } }, "overlay" end
      vim.api.nvim_buf_set_extmark(buf, ns, i - 1, 0, mark)
    end
  end
end

local function set_hl()
  vim.api.nvim_set_hl(0, "MergeMarker", { fg = "#ffffff", bg = "#ff007c", bold = true }) -- deep pink: no code uses it
  vim.api.nvim_set_hl(0, "MergeOurs", { bg = "#1f3a2e" }) -- left: green tint
  vim.api.nvim_set_hl(0, "MergeTheirs", { bg = "#1d2b4a" }) -- right: blue tint
  vim.api.nvim_set_hl(0, "MergeBase", { fg = "#565f89", italic = true })
end

-- After a file is resolved: refresh, then the next conflicted file, or close when none are left.
local function goto_next(view, root)
  local nxt = vim.fn.systemlist({ "git", "-C", root, "diff", "--name-only", "--diff-filter=U" })[1]
  if not nxt then
    vim.cmd("DiffviewClose")
    return vim.notify("merge: all conflicts resolved 🎉  Next: run `conflict-done` in a shell")
  end
  view:update_files()
  vim.defer_fn(function() view:set_file_by_path(nxt, true) end, 400)
end

local function current()
  local view = require("diffview.lib").get_current_view()
  local entry = view and view.cur_entry
  if not entry then return end
  return view, view.adapter.ctx.toplevel, entry.path
end

-- <leader>md: save, mark resolved (git add), jump to the next conflicted file.
local function merge_done()
  local view, root = current()
  local path = vim.api.nvim_buf_get_name(0)
  if not view or path == "" or path:match("^diffview://") then
    return vim.notify("merge: go to the middle (RESULT) pane first", vim.log.levels.WARN)
  end
  if vim.fn.search([[^\(<<<<<<<\|>>>>>>>\)]], "nw") > 0 then
    return vim.notify("merge: conflict markers still in this file", vim.log.levels.WARN)
  end
  vim.cmd("write")
  vim.system({ "git", "-C", root, "add", "--", path }):wait()
  goto_next(view, root)
end

-- <leader>mH / mL: whole file LEFT / RIGHT. Also settles delete-vs-edit conflicts (status DU / UD), which have
-- no markers: keeping the side that deleted the file = git rm, keeping the side that edited it = git add.
local function take_file(side)
  return function()
    local view, root, rel = current()
    if not view then return end
    local xy = vim.fn.system({ "git", "-C", root, "status", "--porcelain=v1", "--", rel }):sub(1, 2)
    local deleted = ({ DU = "ours", UD = "theirs" })[xy] -- which side deleted it
    if not deleted then return require("diffview.actions").conflict_choose_all(side)() end
    local cmd = side == deleted and "rm" or "add"
    local r = vim.system({ "git", "-C", root, cmd, "--", rel }):wait()
    if r.code ~= 0 then return vim.notify("merge: git " .. cmd .. " failed: " .. r.stderr, vim.log.levels.ERROR) end
    vim.notify(("merge: %s %s"):format(cmd == "rm" and "deleted" or "kept", rel))
    goto_next(view, root)
  end
end

return {
  {
    "sindrets/diffview.nvim",
    cmd = { "DiffviewOpen", "DiffviewClose", "DiffviewFileHistory", "DiffviewRefresh" },
    opts = function()
      local actions = require("diffview.actions")
      local off = {}
      for _, lhs in ipairs({ "<leader>co", "<leader>ct", "<leader>cb", "<leader>ca", "<leader>cO", "<leader>cT", "<leader>cB", "<leader>cA" }) do
        off[#off + 1] = { "n", lhs, false }
      end
      local merge = {
        { "n", "<leader>mh", actions.conflict_choose("ours"), { desc = "Merge: take LEFT (ours)" } },
        { "n", "<leader>ml", actions.conflict_choose("theirs"), { desc = "Merge: take RIGHT (theirs)" } },
        { "n", "<leader>mb", actions.conflict_choose("all"), { desc = "Merge: take BOTH (left, then right)" } },
        { "n", "<leader>mB", actions.conflict_choose("base"), { desc = "Merge: take BASE" } },
        { "n", "<leader>mx", actions.conflict_choose("none"), { desc = "Merge: take NONE" } },
        { "n", "<leader>mH", take_file("ours"), { desc = "Merge: whole file LEFT (incl. keep/accept delete)" } },
        { "n", "<leader>mL", take_file("theirs"), { desc = "Merge: whole file RIGHT (incl. keep/accept delete)" } },
        { "n", "<leader>mX", actions.conflict_choose_all("none"), { desc = "Merge: whole file NONE" } },
        { "n", "<leader>md", merge_done, { desc = "Merge: file done (save, mark resolved, next)" } },
        { "n", "<leader>mq", "<cmd>DiffviewClose<cr>", { desc = "Merge: close the merge window" } },
      }
      set_hl()
      vim.api.nvim_create_autocmd("ColorScheme", { callback = set_hl })
      return {
        enhanced_diff_hl = true,
        view = {
          merge_tool = {
            layout = "diff3_horizontal", -- OURS | RESULT | THEIRS; g<C-x> cycles (e.g. to see BASE)
            disable_diagnostics = true, -- conflict markers are not syntax errors
            winbar_info = true,
          },
          file_history = { winbar_info = true },
        },
        hooks = {
          diff_buf_win_enter = function(bufnr, _, ctx)
            vim.opt_local.fillchars:append({ diff = " " }) -- no ╱╱╱ stripes
            if not ctx.layout_name:match("^diff3") and not ctx.layout_name:match("^diff4") then return end
            if ctx.symbol ~= "b" then return end -- b = RESULT in merge layouts
            pcall(function() require("gitsigns").detach(bufnr) end)
            pcall(vim.lsp.inlay_hint.enable, false, { bufnr = bufnr })
            paint(bufnr)
            if not vim.b[bufnr].merge_paint then
              vim.b[bufnr].merge_paint = true
              vim.api.nvim_create_autocmd({ "TextChanged", "TextChangedI", "BufWritePost" }, {
                buffer = bufnr,
                callback = function() paint(bufnr) end,
              })
            end
          end,
        },
        keymaps = {
          view = vim.list_extend(vim.list_extend({}, off), merge),
          -- file list: whole-file keys + close (block keys need the cursor in RESULT)
          file_panel = vim.list_extend(vim.list_extend({}, off), vim.tbl_filter(function(m)
            return m[2]:match("^<leader>m[HLXq]$") ~= nil
          end, merge)),
        },
      }
    end,
    -- stylua: ignore
    keys = {
      { "<leader>gv", function()
          local lib = require("diffview.lib")
          if lib.get_current_view() then vim.cmd("DiffviewClose") else vim.cmd("DiffviewOpen") end
        end, desc = "Diffview Toggle" },
      { "<leader>gm", "<cmd>DiffviewOpen<cr>", desc = "Diffview Merge Conflicts" },
      { "<leader>gF", "<cmd>DiffviewFileHistory %<cr>", desc = "Diffview File History" },
    },
  },
  {
    "folke/which-key.nvim",
    opts = { spec = { { "<leader>m", group = "merge (in diffview)" } } },
  },
}
