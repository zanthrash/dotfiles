-- Notes vault in nvim: obsidian.nvim + <leader>n group. Helpers live in lua/notes.lua.
local VAULT = vim.fn.expand("~/Notes")
local notes = function(fn, ...)
  local args = { ... }
  return function() require("notes")[fn](unpack(args)) end
end

return {
  {
    "obsidian-nvim/obsidian.nvim",
    version = "*",
    cmd = "Obsidian",
    event = { "BufReadPre " .. VAULT .. "/*.md", "BufNewFile " .. VAULT .. "/*.md" },
    init = function() require("notes").setup_autocmds() end,
    opts = {
      legacy_commands = false,
      workspaces = { { name = "notes", path = VAULT } },
      picker = { name = "snacks.picker" },
      note_id_func = function(title) return title or tostring(os.time()) end, -- filename = title as typed
      new_notes_location = "notes_subdir",
      notes_subdir = "inbox",
      daily_notes = { folder = "daily", date_format = "YYYY-MM-DD", template = "daily.md", workdays_only = false },
      templates = { folder = "templates" },
      attachments = { folder = "/assets" }, -- paste needs pngpaste (Brewfile)
      checkbox = { order = { " ", "x", "-" } },
      frontmatter = { enabled = false }, -- no frontmatter unless a Bases view needs it
      ui = { enable = false }, -- render-markdown draws; its auto-detect misses it and both draw → clipped text
    },
    keys = {
      -- all work from any cwd. In-note: <CR> follow link / toggle box, ]o [o, gd, grr, grn (plugin defaults)
      { "<leader>nd", "<cmd>Obsidian today<cr>", desc = "Notes: Today" },
      { "<leader>ny", "<cmd>Obsidian yesterday<cr>", desc = "Notes: Yesterday" },
      { "<leader>nD", "<cmd>Obsidian dailies<cr>", desc = "Notes: Dailies" },
      { "<leader>nm", notes("new_meeting"), desc = "Notes: New Meeting" },
      { "<leader>np", function() Snacks.picker.files({ cwd = VAULT .. "/projects", title = "Projects" }) end, desc = "Notes: Projects" },
      { "<leader>nP", "<cmd>Obsidian new_from_template<cr>", desc = "Notes: New From Template" },
      { "<leader>nn", "<cmd>Obsidian new<cr>", desc = "Notes: New (inbox)" },
      { "<leader>nc", notes("capture_todo"), desc = "Notes: Capture Todo → daily" },
      { "<leader>nf", "<cmd>Obsidian quick_switch<cr>", desc = "Notes: Find Note" },
      { "<leader>ns", function() Snacks.picker.grep({ cwd = VAULT }) end, desc = "Notes: Grep" },
      { "<leader>nt", function() Snacks.picker.grep({ cwd = VAULT, search = [=[^\s*[-*] \[ \]]=], regex = true, live = false, title = "Open Todos" }) end, desc = "Notes: Open Todos" },
      { "<leader>n#", "<cmd>Obsidian tags<cr>", desc = "Notes: Tags" },
      { "<leader>nb", "<cmd>Obsidian backlinks<cr>", desc = "Notes: Backlinks" },
      { "<leader>ni", "<cmd>Obsidian paste_img<cr>", desc = "Notes: Paste Image" },
      { "<leader>no", "<cmd>Obsidian open<cr>", desc = "Notes: Open in Obsidian" },
    },
  },

  -- <leader>n was Notification History; Noice history stays at <leader>snh.
  { "folke/snacks.nvim", keys = { { "<leader>n", false } } },
  { "folke/which-key.nvim", opts = { spec = { { "<leader>n", group = "notes" } } } },

  -- LazyVim turns render-markdown checkboxes off; turn them on for the 3 todo states (open/done/dropped).
  {
    "MeanderingProgrammer/render-markdown.nvim",
    opts = {
      checkbox = {
        enabled = true,
        unchecked = { icon = "󰄱 " },
        checked = { icon = "󰱒 " },
        custom = { todo = { raw = "[-]", rendered = "󰅘 ", highlight = "RenderMarkdownTodo" } }, -- dropped
      },
    },
  },

  -- markdownlint fights imported Logseq bullets; skip it inside the vault.
  {
    "mfussenegger/nvim-lint",
    opts = {
      linters = {
        ["markdownlint-cli2"] = {
          condition = function(ctx) return not ctx.filename:find(VAULT .. "/", 1, true) end,
        },
      },
    },
  },
}
