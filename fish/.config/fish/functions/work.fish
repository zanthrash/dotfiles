# Unit-of-work lifecycle: worktree (wt) + tmux session (sesh), or a TUIOS session when run inside TUIOS
# (docs/tuios-workflow.md). Terminal workflow 2026, ticket 07.
# This only orders the tools; wt never touches tmux, sesh never touches git.
#   work new [branch]      new worktree from the default branch, then open its session
#   work open [branch]     existing branch/PR: reuse or create its worktree, then open its session
#   work done [--force]    check for loose work, leave + kill the session, remove the worktree
function work -d "worktree + tmux session lifecycle: new | done"
    switch "$argv[1]"
        case new
            set -l branch $argv[2]
            test -n "$branch"; or read -P "new work branch: " branch
            test -n "$branch"; or return 1
            command wt switch --create $branch --no-cd; or return
            set -l path (__work_path $branch); or return
            __work_go $path

        case open
            # Existing branch (mine or a PR to review): reuse its worktree, else make one from the remote.
            set -l branch $argv[2]
            test -n "$branch"; or read -P "open branch: " branch
            test -n "$branch"; or return 1
            set -l path (__work_path $branch)
            if not set -q path[1]
                git fetch -q origin $branch 2>/dev/null
                command wt switch $branch --no-cd; or return
                set path (__work_path $branch); or return
            end
            __work_go $path

        case done
            set -l top (git rev-parse --show-toplevel); or return
            set -l main (git worktree list --porcelain | string replace -rf '^worktree ' '')[1]
            if test "$top" = "$main"
                echo "work done: this is the main checkout, nothing to remove" >&2
                return 1
            end
            set -l branch (git branch --show-current)

            # Report loose work; ask, don't block — abandoned work must stay cleanable.
            set -l problems
            set -l dirty (git status --porcelain)
            set -q dirty[1]; and set -a problems (count $dirty)" uncommitted/untracked file(s)"
            set -l unpushed (git log --oneline HEAD --not --remotes)
            set -q unpushed[1]; and set -a problems (count $unpushed)" commit(s) not on any remote"
            # In a gh stack, every layer's branch counts; otherwise just this one. PR state comes
            # live from GitHub: `gh stack view` caches it locally and goes stale until a sync.
            # Only my PRs count: a teammate's PR checked out for review isn't loose work.
            set -l branches (gh stack view --json 2>/dev/null | jq -r '.branches[].name' 2>/dev/null)
            set -q branches[1]; or set branches $branch
            set -l prs "unknown (gh failed)"
            set -l open (gh pr list --state open --author @me --limit 200 --json headRefName,url 2>/dev/null)
            and set prs (printf '%s\n' $open | jq -r '.[] | select(.headRefName | IN($ARGS.positional[])) | "\(.headRefName) \(.url)"' --args $branches)
            for pr in $prs
                set -a problems "open PR: $pr"
            end

            set -l rm_flags --foreground
            if set -q problems[1]
                printf '  ! %s\n' $problems
                if not contains -- --force $argv
                    read -P "remove '$branch' anyway? [y/N] " ok
                    string match -qi y -- "$ok"; or return 1
                end
                set -a rm_flags --force
            end

            # Remove first, kill sessions last: this may be running inside the doomed session.
            cd $main
            command wt remove $rm_flags $branch; or return
            if set -q TUIOS_SESSION
                ~/.config/tuios/scripts/work-layout (basename $main) $main
                tuios kill-session (basename $top) 2>/dev/null
                return
            end
            set -q TMUX; and sesh connect $main
            for line in (tmux list-sessions -F '#{session_path}	#{session_name}' 2>/dev/null)
                set -l f (string split \t -- $line)
                test "$f[1]" = "$top"; and tmux kill-session -t "=$f[2]"
            end

        case '*'
            echo "usage: work new [branch] | work open [branch] | work done [--force]" >&2
            return 1
    end
end

# Open the session for a worktree: TUIOS (standard layout) when inside TUIOS, else sesh/tmux.
function __work_go -a path
    if set -q TUIOS_SESSION
        ~/.config/tuios/scripts/work-layout (basename $path) $path
    else
        sesh connect $path
    end
end

function __work_path -a branch -d "worktree path for a branch"
    set -l wt
    for line in (git worktree list --porcelain)
        switch $line
            case 'worktree *'
                set wt (string replace 'worktree ' '' -- $line)
            case "branch refs/heads/$branch"
                echo $wt
                return 0
        end
    end
    return 1
end
