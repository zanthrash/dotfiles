# `tuios` with no args: pick a session first (running ones, Worktrunk worktrees, sesh, zoxide) instead of
# landing in a new empty session-0. Any args go straight to tuios; `command tuios` skips the picker.
function tuios --wraps tuios -d "tuios; no args = session picker"
    if test (count $argv) -eq 0; and not set -q TUIOS_SESSION
        ~/.config/tuios/scripts/sesh-pick
    else
        command tuios $argv
    end
end
