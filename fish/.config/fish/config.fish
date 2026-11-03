if status is-interactive

end

# SOURCES
source ~/.config/fish/my_functions.fish

# LOCAL config
if test -e ~/.config/local.fish
    source ~/.config/local.fish
end

# PATHS
fish_add_path /opt/homebrew/bin
fish_add_path ~/.local/bin

fnm env --use-on-cd --shell fish | source

set -g fish_key_bindings fish_vi_key_bindings

# Emulates vim's cursor shape behavior
# Set the normal and visual mode cursors to a block
set fish_cursor_default block blink
# Set the insert mode cursor to a line
set fish_cursor_insert line blink
# Set the replace mode cursors to an underscore
set fish_cursor_replace_one underscore blink
set fish_cursor_replace underscore blink
# Set the external cursor to a line. The external cursor appears when a command is started.
# The cursor shape takes the value of fish_cursor_default when fish_cursor_external is not specified.
set fish_cursor_external line
# The following variable can be used to configure cursor shape in
# visual mode, but due to fish_cursor_default, is redundant here
set fish_cursor_visual block

set fish_vi_force_cursor 1

starship init fish | source
zoxide init fish | source
# script-hop: run the picked task in this shell and save the real command to history/atuin
hop --init fish | source

alias vim="nvim"
alias vi="nvim"

# XDG: lazygit + k9s read ~/.config (stowable) instead of ~/Library/Application Support (terminal-workflow 10)
set -gx XDG_CONFIG_HOME $HOME/.config

# Abbreviations
abbr --add tc 'tsc --noEmit'
abbr --add pi 'pnpm install'
abbr --add pa 'pnpm add'
abbr --add pd 'pnpm dev'

# gh stack (terminal-workflow 08): one worktree per stack; layers move with up/down
abbr --add gsi 'gh stack init'
abbr --add gsa 'gh stack add'
abbr --add gsu 'gh stack up'
abbr --add gsd 'gh stack down'
abbr --add gst 'gh stack top'
abbr --add gsb 'gh stack bottom'
abbr --add gsv 'gh stack view'
abbr --add gss 'gh stack sync --prune'
abbr --add gsp 'gh stack submit'
abbr --add gsm 'gh stack merge'

# bun
set --export BUN_INSTALL "$HOME/.bun"
set --export PATH $BUN_INSTALL/bin $PATH

# opencode
fish_add_path /Users/zanthrash/.opencode/bin

# pnpm
set -gx PNPM_HOME "/Users/zanthrash/Library/pnpm"
if not string match -q -- $PNPM_HOME $PATH
  set -gx PATH "$PNPM_HOME" $PATH
end
# pnpm end
mise activate fish | source

# Added by OrbStack: command-line tools and integration
# This won't be added again if you remove it.
source ~/.orbstack/shell/init2.fish 2>/dev/null || :

if status is-interactive
    atuin init fish | source
end

# peon-ping quick controls
function peon; bash /Users/zanthrash/.claude/hooks/peon-ping/peon.sh $argv; end

# TUIOS: after a reboot, restored panes are fresh shells. Reopen nvim in the "edit" pane (work-layout names it);
# Claude resumes on its own (tuios resume_agents). Tests/servers stay off. docs/tuios-workflow.md
if status is-interactive; and set -q TUIOS_RESTORED
    test (tuios get-window $TUIOS_PANE_ID --json 2>/dev/null | jq -r .display_name) = edit; and nvim .
end

# qlty
set --export QLTY_INSTALL "$HOME/.qlty"
set --export PATH $QLTY_INSTALL/bin $PATH
