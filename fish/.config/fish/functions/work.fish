# Unit-of-work lifecycle: worktree (wt) + tmux session (sesh), or a TUIOS session when run inside TUIOS
# (docs/tuios-workflow.md). Terminal workflow 2026, ticket 07.
# This only orders the tools; wt never touches tmux, sesh never touches git.
#   work new [branch]      new worktree from the default branch, then open its session
#   work new --pick        (leader N) pick the repo first, then branch from the latest origin default branch
#   work open [branch]     existing branch/PR: reuse or create its worktree, then open its session
#   work done [--force]    check for loose work, leave + kill the session, remove the worktree
function work -d "worktree + tmux session lifecycle: new | done"
    switch "$argv[1]"
        case new
            set -l base_flags
            if test "$argv[2]" = --pick
                set -e argv[2]
                set -l repo (__work_pick_repo); or return 1
                cd $repo; or return
                git fetch -q origin; or return
                set -l base (git symbolic-ref -q --short refs/remotes/origin/HEAD); or set base origin/main
                set base_flags --base $base
                echo "repo: "(basename $repo)"   base: $base"
            end
            set -l branch $argv[2]
            test -n "$branch"; or read -P "new work branch: " branch
            test -n "$branch"; or return 1
            command wt switch --create $branch $base_flags --no-cd; or return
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
            # TUIOS: the session name is the worktree folder; use it, not whichever pane had the focus.
            if set -q TUIOS_SESSION
                set -l wt_dir ~/work/.worktrees/$TUIOS_SESSION
                if test -d $wt_dir
                    cd $wt_dir
                else if string match -q '*.*' -- $TUIOS_SESSION
                    # Worktree already gone (e.g. an earlier `done` was cut off): just close the session.
                    set -l main ~/work/(string split -m1 . -- $TUIOS_SESSION)[1]
                    echo "worktree already removed; closing session $TUIOS_SESSION"
                    __work_close_tuios $TUIOS_SESSION $main
                    return
                end
            end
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
                __work_close_tuios (basename $top) $main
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

# fzf over main checkouts of git repos (sesh config + zoxide); the current session's repo first.
function __work_pick_repo
    set -l here (git worktree list --porcelain 2>/dev/null | string replace -rf '^worktree ' '')[1]
    begin
        set -q here[1]; and echo $here
        for d in (sesh list -c -z --json 2>/dev/null | jq -r '.[].Path')
            # a repo's top level and its main worktree (not a linked worktree, not a subfolder)
            test -d $d/.git; and echo $d
        end
    end | awk '!seen[$0]++' | string replace $HOME '~' \
        | fzf --prompt='base repo> ' --reverse --height=100% | string replace -r '^~' $HOME
end

# Close a TUIOS work session and land in the repo's main session. The kill runs detached, a moment
# later: switching sessions ends this popup, so anything after the switch would never run.
function __work_close_tuios -a session main
    nohup sh -c 'sleep 2; tuios kill-session "$1"' _ $session >/dev/null 2>&1 &
    disown
    if test -d $main
        ~/.config/tuios/scripts/work-layout (basename $main) $main
    else
        nohup sh -c 'sleep 0.3; tuios switch-session -s "$1" dash' _ $TUIOS_SESSION >/dev/null 2>&1 & # after this box exits (see work-layout)
        disown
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
