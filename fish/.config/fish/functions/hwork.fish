# Unit-of-work lifecycle: worktree (wt) + Herdr space (herdr-app). Sibling of work.fish, which uses tmux/sesh.
# This only orders the tools; wt never touches Herdr, herdr-app never touches git. Never deletes anything.
#   hwork [--dry-run] new <branch>     new worktree from the default branch, then open a focused space
#   hwork [--dry-run] open <branch>    existing branch/PR: reuse or create its worktree, then open a space
# --dry-run prints the commands instead of running them.
function hwork -d "worktree + Herdr space lifecycle: new | open"
    # --dry-run is accepted anywhere in argv, so a misplaced flag can never run for real.
    set -l dry 0
    while set -l i (contains -i -- --dry-run $argv)
        set dry 1
        set -e argv[$i]
    end

    set -l cmd $argv[1]
    set -l branch $argv[2]
    if test (count $argv) -ne 2; or not contains -- "$cmd" new open
        echo "usage: hwork [--dry-run] new <branch> | hwork [--dry-run] open <branch>" >&2
        return 1
    end
    # Rejects leading dashes, globs (__work_path matches as a glob) and other odd ref names.
    if not git check-ref-format --branch "$branch" >/dev/null 2>&1
        echo "hwork: invalid branch name: $branch" >&2
        return 1
    end

    # __work_path lives in work.fish; autoload that file so the helper exists (fish loads per function name).
    functions -q work
    if not functions -q __work_path
        echo "hwork: __work_path helper not found (fish/.config/fish/functions/work.fish)" >&2
        return 1
    end

    # Space name: <repo>:<branch with slashes as dashes>; repo = main checkout's directory name.
    set -l main (git worktree list --porcelain | string replace -rf '^worktree ' '')[1]
    test -n "$main"; or return
    set -l name (path basename $main)":"(string replace -a / - -- $branch)

    set -l path
    switch $cmd
        case new
            if test $dry = 1
                echo "command wt switch --create "(string escape -- $branch)" --no-cd"
                set path "<worktree path of $branch>"
            else
                command wt switch --create $branch --no-cd; or return
                set path (__work_path $branch); or return
            end

        case open
            # Existing branch (mine or a PR to review): reuse its worktree, else make one from the remote.
            set path (__work_path $branch)
            if not set -q path[1]
                if test $dry = 1
                    echo "git fetch -q origin "(string escape -- $branch)
                    echo "command wt switch "(string escape -- $branch)" --no-cd"
                    set path "<worktree path of $branch>"
                else
                    git fetch -q origin $branch 2>/dev/null
                    command wt switch $branch --no-cd; or return
                    set path (__work_path $branch); or return
                end
            end
    end

    # New spaces take focus (no --focus false). On failure the worktree stays in place.
    if test $dry = 1
        echo "herdr-app do space.new --name "(string escape -- $name)" --folder "(string escape -- $path)
        return 0
    end
    if not command -q herdr-app
        echo "hwork: herdr-app not found; worktree left in place at $path" >&2
        return 1
    end
    herdr-app do space.new --name "$name" --folder $path
    or begin
        echo "hwork: herdr-app failed; worktree left in place at $path" >&2
        return 1
    end
end
