# Unit-of-work lifecycle: worktree (wt) + tmux session (sesh), or a TUIOS session when run inside TUIOS
# (docs/tuios-workflow.md). Terminal workflow 2026, ticket 07.
# This only orders the tools; wt never touches tmux, sesh never touches git.
#   work new [branch]      new worktree from the default branch, then open its session
#   work new --pick        (leader N) pick the repo, then the base branch (default: origin default branch)
#   work new --repo DIR --base REF BRANCH   the same, no questions (Rex palette "Work: New")
#   work open [branch]     existing branch/PR: reuse or create its worktree, then open its session
#   work done [--force]    check for loose work, leave + kill the session, remove the worktree
#   work done --check      only list the loose work (exit 1 if any); Rex palette "Work: Done" asks first
#   work clean             walk all worktrees: keep / remove / park (intent note) + remove (__work_clean.fish)
function work -d "worktree + tmux session lifecycle: new | done"
    switch "$argv[1]"
        case new
            set -l base_flags
            if test "$argv[2]" = --repo # no questions: work new --repo DIR --base REF BRANCH
                cd $argv[3]; or return
                git fetch -q origin; or return
                set base_flags --base $argv[5]
                set argv $argv[1] $argv[6]
            else if test "$argv[2]" = --pick
                set -e argv[2]
                set -l repo (__work_pick_repo); or return 1
                cd $repo; or return
                git fetch -q origin; or return
                set -l default (git symbolic-ref -q --short refs/remotes/origin/HEAD); or set default origin/main
                set -l base (__work_pick_base $default); or return 1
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
            # TUIOS/Rex: the session name is the worktree folder; use it, not whichever pane had the focus.
            set -l sname $TUIOS_SESSION
            set -q REX_SESSION; and set sname (__work_rex_label)
            if test -n "$sname"
                set -l wt_dir ~/work/.worktrees/$sname
                if test -d $wt_dir
                    cd $wt_dir
                else if string match -q '*.*' -- $sname; and not git rev-parse --is-inside-work-tree >/dev/null 2>&1
                    # Worktree already gone (e.g. an earlier `done` was cut off): just close the session.
                    set -l main ~/work/(string split -m1 . -- $sname)[1]
                    contains -- --check $argv; and return 0
                    echo "worktree already removed; closing session $sname"
                    __work_close $sname $main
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

            if contains -- --check $argv
                printf '%s\n' $problems
                not set -q problems[1]
                return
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
            if set -q TUIOS_SESSION; or set -q REX_SESSION
                __work_close (basename $top) $main
                return
            end
            set -q TMUX; and sesh connect $main
            for line in (tmux list-sessions -F '#{session_path}	#{session_name}' 2>/dev/null)
                set -l f (string split \t -- $line)
                test "$f[1]" = "$top"; and tmux kill-session -t "=$f[2]"
            end

        case clean
            __work_clean

        case '*'
            echo "usage: work new [branch] | work open [branch] | work done [--force] | work clean" >&2
            return 1
    end
end

# fzf over main checkouts of git repos (sesh config + zoxide); the current session's repo first.
function __work_pick_repo
    __work_repos | string replace $HOME '~' \
        | fzf --prompt='base repo> ' --reverse --height=100% | string replace -r '^~' $HOME
end

function __work_repos
    set -l here (git worktree list --porcelain 2>/dev/null | string replace -rf '^worktree ' '')[1]
    begin
        set -q here[1]; and echo $here
        for d in (sesh list -c -z --json 2>/dev/null | jq -r '.[].Path')
            # a repo's top level and its main worktree (not a linked worktree, not a subfolder)
            test -d $d/.git; and echo $d
        end
    end | awk '!seen[$0]++'
end

# fzf over origin branches, newest first; the default branch on top so Enter keeps it.
function __work_pick_base -a default
    __work_bases $default | fzf --prompt='base branch> ' --reverse --height=100%
end

function __work_bases -a default
    begin
        echo $default
        git for-each-ref --sort=-committerdate --format='%(refname:short)' refs/remotes/origin \
            | string match -v -e HEAD | string match -v origin
    end | awk '!seen[$0]++'
end

# Close a TUIOS/Rex work session and land in the repo's main session. The kill runs detached, a moment
# later: switching sessions ends this popup, so anything after the switch would never run.
# Rex: prints the main session's id last; the palette action switches the app to it.
function __work_close -a session main
    if set -q REX_SESSION
        nohup sh -c 'sleep 2; rex kill "$1"' _ $REX_SESSION >/dev/null 2>&1 &
        disown
        test -d $main; and ~/.config/rex/scripts/sess work (basename $main) $main
        return 0
    end
    nohup sh -c 'sleep 2; tuios kill-session "$1"' _ $session >/dev/null 2>&1 &
    disown
    if test -d $main
        ~/.config/tuios/scripts/work-layout (basename $main) $main
    else
        ~/.config/tuios/scripts/switch-later dash # after this box exits
    end
end

# Rex session label of the session this runs in.
function __work_rex_label
    rex ls --json | jq -r --arg s $REX_SESSION '.sessions[] | select(.session_id == $s) | .label'
end

# Open the session for a worktree: Rex or TUIOS (standard layout) when inside one, else sesh/tmux.
# Rex: prints the session id last; the palette action switches the app to it (typed in a shell: cmd+k).
function __work_go -a path
    if set -q REX_SESSION
        ~/.config/rex/scripts/sess work (basename $path) $path
        isatty stdout; and echo "session "(basename $path)" ready: cmd+k to switch"
    else if set -q TUIOS_SESSION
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
