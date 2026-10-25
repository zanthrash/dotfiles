# Install: brew bundle --file ~/dotfiles/Brewfile
# Not in Homebrew (see README): Claude Code CLI, slk, gh extensions.

# ── terminal + shell ──────────────────────────────────────────────────────────
cask "ghostty"                 # terminal
brew "fish"                    # shell
brew "fisher"                  # fish plugins (fish/.config/fish/fish_plugins)
brew "starship"                # prompt
brew "atuin"                   # shell history search
brew "zoxide"                  # smart cd
brew "stow"                    # links these dotfiles into ~
cask "font-jetbrains-mono-nerd-font"
cask "font-maple-mono"         # ghostty italics

# ── tmux layer ────────────────────────────────────────────────────────────────
brew "tmux"
brew "tpack"                   # tmux plugin manager (C-Space I installs plugins)
brew "sesh"                    # session picker (C-Space s)
brew "fzf"                     # pickers: sesh, agent list (C-Space A), extrakto
brew "worktrunk"               # wt: one worktree per branch (C-Space N/O/X)
brew "lazygit"                 # C-Space G, <leader>gg
brew "git-delta"               # diffs in git + lazygit
brew "superfile"               # spf: file manager TUI (C-Space e)

# ── editor ────────────────────────────────────────────────────────────────────
brew "neovim"                  # LazyVim; plugins + LSPs install themselves on first start
brew "ripgrep"                 # nvim grep
brew "fd"                      # nvim file picker
brew "mermaid-cli"             # mmdc: mermaid diagrams render inline in nvim
brew "imagemagick"             # magick: non-png images in nvim
brew "pngpaste"                # paste images into Obsidian notes from nvim
cask "obsidian"                # the ~/Notes vault (nvim edits it too)

# ── window manager ────────────────────────────────────────────────────────────
# Hyper = right Command (Karabiner) / Moonlander key. Guide: docs/window-manager.md
tap "nikitabobko/tap"          # newer brew: run `brew trust nikitabobko/tap` first
cask "nikitabobko/tap/aerospace" # tiling + workspaces
tap "FelixKratz/formulae"
brew "borders"                 # JankyBorders: focus border, colour = AeroSpace mode
cask "karabiner-elements"      # right Cmd = Hyper, Caps = Ctrl/Esc on the MBP

# ── GitHub, k8s, runtimes ─────────────────────────────────────────────────────
brew "gh"                      # + extensions: gh-dash, gh-stack (README)
brew "kubernetes-cli"          # kubectl
brew "k9s"                     # C-Space k
brew "mise"                    # per-repo tool versions
brew "fnm"                     # node versions
brew "pnpm"
brew "jq"

# ── other tools I use (not needed by this setup) ──────────────────────────────
brew "ack"
brew "bat"
brew "elixir"
brew "eza"
brew "glib"
brew "glow"
brew "gptscript"
brew "httpie"
brew "pipx"
brew "pyenv"
brew "pyenv-virtualenv"
brew "thefuck"
brew "tldr"
brew "tree"
brew "wget"
brew "z"
brew "zellij"                  # replaced by tmux; config kept in zellij/ (not stowed)
tap "supabase/tap"
brew "supabase/tap/supabase"
cask "font-fira-code"
cask "font-hack-nerd-font"
cask "font-jetbrains-mono"
cask "kitty"
vscode "dbaeumer.vscode-eslint"
vscode "esbenp.prettier-vscode"
vscode "github.copilot"
vscode "github.copilot-chat"
vscode "ms-azuretools.vscode-docker"
vscode "ms-python.debugpy"
vscode "ms-python.python"
vscode "ms-python.vscode-pylance"
vscode "ms-vscode-remote.remote-containers"
vscode "neotan.vscode-auto-restart-typescript-eslint-servers"
vscode "postman.postman-for-vscode"
vscode "vscodevim.vim"
