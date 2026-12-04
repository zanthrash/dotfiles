-- Rex config. My TUIOS workflows as command-palette actions (shift+cmd+p), no extra keys:
-- Rex's default shortcuts stay as shipped. docs/rex.md has the map from TUIOS keys.
-- Session switches use rex.client.queue("session.select"), so the app needs no Remote Control.

-- Migrated from ~/.config/ghostty/config:32 (keybind = shift+enter=text:\x1b\r)
-- tmux and zellij bindings left out by request: Rex defaults kept.
rex.bind("shift+enter", "pane.send_key", { key = "alt+enter" })

local HOME = os.getenv("HOME")
local SCRIPTS = HOME .. "/.config/rex/scripts"
local FISH = "/opt/homebrew/bin/fish"
local SHELL = "com.superlogical.terminal.shell"
local TERM = "com.superlogical.terminal"

-- fish -l -c CODE as the action's session, so `work` sees $REX_SESSION. Fails the action on error.
local function fish(ctx, code, cwd)
  -- `functions -q work` loads work.fish, which also defines the __work_* helpers
  local r, err = rex.exec({ FISH, "-l", "-c", "functions -q work; " .. code }, {
    cwd = cwd or HOME, timeout = 300,
    env = { REX_SESSION = ctx.session_id or false, REX_BLOCK = ctx.block_id or false },
  })
  if r == nil then error(err, 0) end
  return r
end

local function must(r, what)
  if not r.ok then error(what .. ": " .. ((r.stderr ~= "" and r.stderr) or r.stdout), 0) end
  return r
end

local function lines(s)
  local t = {}
  for l in s:gmatch("[^\n]+") do t[#t + 1] = l end
  return t
end

-- `sh -c` quoting for a fish argument
local function q(s) return "'" .. s:gsub("'", "\\'") .. "'" end

-- The last session id a script printed → show that session in the app.
local function go(r)
  local id = r.stdout:match("(session:[%w%-]+)%s*$")
  if not id then error("no session id in: " .. r.stdout .. r.stderr, 0) end
  rex.client.queue("session.select", { session_id = id })
  return id
end

-- Working directory of the focused pane.
local function here(ctx)
  local p = ctx.block_id and rex.block.call(TERM, "process", { block_id = ctx.block_id })
  return (p and p.foreground and p.foreground.cwd) or HOME
end

-- A floating pane (TUIOS popup / scratch) running argv; it closes when the program ends.
local function float(argv, cwd)
  local _, err = rex.session.new_layer{
    bounds = { 0.06, 0.05, 0.88, 0.9 }, focus = true,
    layout = rex.layout.block{ flavor = SHELL, options = { command = argv, cwd = cwd or HOME } },
  }
  if err then error(err, 0) end
end

local function action(name, title, category, run, keywords)
  rex.action{ name = name, title = title, category = category, run = run, keywords = keywords and table.concat(keywords, " ") }
end

-- ── unit of work (fish `work`: Worktrunk worktree + session: code = nvim | claude, run = shell) ──
action("work_new", "Work: New…", "Work", function(ctx)
  local repos = {}
  for _, d in ipairs(lines(must(fish(ctx, "__work_repos", here(ctx)), "repos").stdout)) do
    repos[#repos + 1] = { id = d, title = d:match("[^/]+$"), subtitle = d:gsub("^" .. HOME, "~"), icon = "folder" }
  end
  local repo = rex.ui.pick{ title = "Base repo", items = repos }
  if not repo then return end
  local bases = lines(must(fish(ctx, "git fetch -q origin; __work_bases (git symbolic-ref -q --short refs/remotes/origin/HEAD; or echo origin/main)", repo), "branches").stdout)
  local base = rex.ui.pick{ title = "Base branch", placeholder = "Enter keeps " .. (bases[1] or "origin/main"), items = bases }
  if not base then return end
  local branch = rex.ui.input{ title = "New work branch (from " .. base .. ")", placeholder = "feat/…", confirm = "Create worktree + session" }
  if not branch or branch == "" then return end
  go(must(fish(ctx, "work new --repo " .. q(repo) .. " --base " .. q(base) .. " " .. q(branch), repo), "work new"))
end, { "worktree", "branch", "session" })

action("work_open", "Work: Open Branch / PR…", "Work", function(ctx)
  local dir = here(ctx)
  local items = {}
  local prs = fish(ctx, "gh pr list --limit 50 --json number,title,headRefName --jq '.[] | \"\\(.headRefName)\\t#\\(.number) \\(.title)\"'", dir)
  for _, l in ipairs(lines(prs.stdout)) do
    local b, t = l:match("([^\t]+)\t(.*)")
    if b then items[#items + 1] = { id = b, title = b, subtitle = t, icon = "branch" } end
  end
  local pick = rex.ui.pick{ title = "Open branch or PR", placeholder = "branch name, or pick a PR", items = items, allow_other = true }
  if not pick then return end
  local branch = type(pick) == "table" and pick.text or pick
  go(must(fish(ctx, "work open " .. q(branch), dir), "work open"))
end, { "worktree", "pr", "checkout" })

action("work_done", "Work: Done (remove worktree, close session)", "Work", function(ctx)
  local dir = here(ctx)
  local check = fish(ctx, "work done --check", dir)
  if not check.ok then
    local problems = check.stdout ~= "" and check.stdout or check.stderr
    local ok = rex.ui.pick{ title = "Loose work: " .. problems:gsub("\n", " · "), items = {
      { id = "no", title = "Keep it", icon = "star" },
      { id = "yes", title = "Remove anyway", subtitle = problems:gsub("\n", " · "), icon = "document" },
    } }
    if ok ~= "yes" then return end
  end
  go(must(fish(ctx, "work done --force", dir), "work done"))
end, { "finish", "remove", "worktree" })

action("work_clean", "Work: Clean Stale Worktrees", "Work", function(ctx)
  float({ FISH, "-c", "work clean; read -P 'press enter '" })
end, { "prune", "park", "worktree" })

-- ── review ──
action("review", "Review: hunk + Adversarial Claude", "Review", function(ctx)
  must(rex.exec({ SCRIPTS .. "/review", here(ctx) }, { env = { REX_SESSION = ctx.session_id }, timeout = 120 }), "review")
end, { "hunk", "diff", "qlty", "unblocked" })

action("gh_dash", "gh dash (PRs; E = Claude review tab)", "Review", function(ctx)
  go(must(rex.exec({ SCRIPTS .. "/sess", "ensure", "dash", HOME, "gh dash" }), "dash"))
end, { "pull requests", "github", "dash" })

action("pr_panel", "PR: This Branch + Checks", "Review", function(ctx)
  float({ HOME .. "/.config/tuios/scripts/pr-panel" }, here(ctx))
end, { "pull request", "ci", "checks" })

-- ── agents, sessions ──
action("board", "Attention Board", "Sessions", function(ctx)
  go(must(rex.exec({ SCRIPTS .. "/sess", "ensure", "board", HOME, "~/.config/attention/attention board" }), "board"))
end, { "mentions", "alerts", "inbox", "agents" })

action("slack", "Slack (slk)", "Sessions", function(ctx)
  go(must(rex.exec({ SCRIPTS .. "/sess", "ensure", "slack", HOME, "slk" }), "slack"))
end, { "chat" })

-- ── tools (TUIOS popups → floating panes; alt+cmd+m minimizes, cmd+w closes) ──
action("k9s", "K9s…", "Tools", function(ctx)
  local env = rex.ui.pick{ title = "k9s cluster", items = {
    { id = "dev", title = "dev", icon = "server" },
    { id = "qa", title = "qa", icon = "server" },
    { id = "prod", title = "prod", subtitle = "read-only", icon = "server" },
  } }
  if not env then return end
  float({ FISH, "-l", "-c", "k9s-here " .. env .. "; or read -P 'press enter '" }, here(ctx))
end, { "kubernetes", "k8s", "cluster" })

action("notes", "Notes: Today", "Notes", function(ctx)
  float({ "nvim", "-c", "Obsidian today" }, HOME .. "/Notes")
end, { "obsidian", "daily", "journal" })

action("todo", "Notes: Quick Todo…", "Notes", function(ctx)
  local t = rex.ui.input{ title = "Todo → today's daily note", confirm = "Add todo" }
  if not t or t == "" then return end
  must(rex.exec({ FISH, "-l", "-c", "nvim --headless -c 'lua require(\"notes\").capture_todo(os.getenv(\"NOTES_TODO\"))' -c qa" },
    { env = { NOTES_TODO = t }, cwd = HOME .. "/Notes", timeout = 60 }), "todo")
end, { "task", "capture" })

action("lazygit", "Lazygit", "Tools", function(ctx)
  float({ "lazygit" }, here(ctx))
end, { "git" })

action("claude_usage", "Claude Usage", "Tools", function(ctx)
  float({ HOME .. "/.config/tmux/scripts/usage-pop" })
end, { "ccusage", "tokens", "cost" })

action("rex_state_save", "Sessions: Save Now (for restore)", "Sessions", function(ctx)
  must(rex.exec({ SCRIPTS .. "/rex-state", "save" }, { timeout = 120 }), "save")
end, { "snapshot", "persist" })

action("rex_state_restore", "Sessions: Relaunch Saved Programs", "Sessions", function(ctx)
  must(rex.exec({ SCRIPTS .. "/rex-state", "restore" }, { timeout = 300 }), "restore")
end, { "restore", "resurrect", "reboot" })
