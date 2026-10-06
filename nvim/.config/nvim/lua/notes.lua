-- Notes vault helpers (notes plan, tickets 06/07). Shared by nvim keys and the tmux quick-todo
-- popup (`nvim --headless`), so there's one way todos get captured.
local M = {}

M.vault = vim.fn.expand("~/Notes") -- synced by Obsidian Sync

function M.in_vault(buf)
  return vim.api.nvim_buf_get_name(buf or 0):sub(1, #M.vault + 1) == M.vault .. "/"
end

-- Append "- [ ] <text>" under today's daily `## Todo`, without opening the file.
-- ponytail: plain readfile/writefile; section ends at the next heading or EOF.
function M.capture_todo(text)
  text = text or vim.fn.input("Todo: ")
  if not text or vim.trim(text) == "" then return end
  local path = ("%s/daily/%s.md"):format(M.vault, os.date("%Y-%m-%d"))
  local lines = vim.fn.filereadable(path) == 1 and vim.fn.readfile(path)
    or vim.fn.readfile(M.vault .. "/templates/daily.md")
  local at
  for i, l in ipairs(lines) do
    if at and l:match("^#") then break end
    if at or l:match("^## Todo") then at = i end
  end
  if not at then
    lines[#lines + 1] = "## Todo"
    at = #lines
  end
  while at > 1 and lines[at] == "" do at = at - 1 end -- after the last item, not trailing blanks
  table.insert(lines, at + 1, "- [ ] " .. vim.trim(text))
  vim.fn.writefile(lines, path)
  vim.notify("todo → daily " .. os.date("%Y-%m-%d"))
end

function M.new_meeting()
  local topic = vim.fn.input("Meeting topic: ")
  if topic == "" then return end
  vim.cmd(("Obsidian new_from_template meetings/%s-%s meeting"):format(os.date("%Y-%m-%d"), topic))
end

-- In-vault overrides (ticket 01): no marksman (obsidian.nvim's LSP covers it), no autoformat,
-- write in place.
function M.setup_autocmds()
  vim.api.nvim_create_autocmd({ "BufReadPost", "BufNewFile" }, {
    pattern = M.vault .. "/*",
    callback = function(ev)
      vim.b[ev.buf].autoformat = false
      vim.bo[ev.buf].backupcopy = "yes"
    end,
  })
  vim.api.nvim_create_autocmd("LspAttach", {
    callback = function(ev)
      local c = vim.lsp.get_client_by_id(ev.data.client_id)
      if c and c.name == "marksman" and M.in_vault(ev.buf) then
        vim.schedule(function() vim.lsp.buf_detach_client(ev.buf, c.id) end)
      end
    end,
  })
end

return M
