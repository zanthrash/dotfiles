# After resolving merge conflicts: check nothing is left, then print the exact next command for this case
# (rebase / merge / cherry-pick / stash). Checks only; never continues, commits, pushes or drops for you.
#   conflict-done          checks 1-3 (cheap)
#   conflict-done --full   also type-check + nx affected lint/test
function conflict-done -d "check conflicts are fully resolved, print the next step"
    set -l root (git rev-parse --show-toplevel 2>/dev/null); or begin
        echo "conflict-done: not in a git repo" >&2
        return 1
    end
    set -l bad 0

    set -l unmerged (git -C $root diff --name-only --diff-filter=U)
    if set -q unmerged[1]
        echo "✗ still conflicted (finish in nvim: <leader>gm):"
        printf '    %s\n' $unmerged
        set bad 1
    else
        echo "✓ no conflicted files"
    end

    set -l markers (rg -l --hidden -g '!.git' '^(<<<<<<<|>>>>>>>)( |$)' $root 2>/dev/null | string replace "$root/" '')
    if set -q markers[1]
        echo "✗ conflict markers left in:"
        printf '    %s\n' $markers
        set bad 1
    else
        echo "✓ no conflict markers"
    end

    set -l junk (git -C $root ls-files --others --exclude-standard | string match -r '.*(_(BACKUP|BASE|LOCAL|REMOTE)_\d+\.[^/]+|\.orig)$')
    if set -q junk[1]
        echo "✗ leftover mergetool files (safe to delete: rm them):"
        printf '    %s\n' $junk
        set bad 1
    else
        echo "✓ no leftover temp files"
    end

    if test $bad -eq 0; and contains -- --full $argv
        pushd $root
        if test -f tsconfig.json
            echo "… type-check"
            pnpm exec tsc --noEmit; or set bad 1
        end
        if test -f nx.json
            echo "… nx affected lint + test"
            pnpm exec nx affected -t lint,test; or set bad 1
        end
        popd
    end

    if test $bad -ne 0
        echo
        echo "Not done yet: fix the ✗ items, then run conflict-done again."
        return 1
    end

    echo
    if test -d (git rev-parse --git-path rebase-merge); or test -d (git rev-parse --git-path rebase-apply)
        echo "Rebase in progress. Next:"
        echo "  git rebase --continue      (or lazygit: m → continue)"
        echo "  more commits may conflict → resolve again → conflict-done"
        echo "  when the rebase is finished: git push --force-with-lease   (stack: gsp / gss)"
    else if test -f (git rev-parse --git-path MERGE_HEAD)
        echo "Merge in progress. Next:"
        echo "  git commit --no-edit       (or lazygit: c)"
    else if test -f (git rev-parse --git-path CHERRY_PICK_HEAD)
        echo "Cherry-pick in progress. Next:"
        echo "  git cherry-pick --continue"
    else
        set -l stash (git stash list --format='%gd %gs' | string match -r '^\S+ .*autostash.*$')[1]
        echo "No merge/rebase running: this was a stash / autostash conflict. Next:"
        echo "  git restore --staged .     (your edits go back to uncommitted)"
        echo "  git status                 (check your work is all there)"
        echo "  commit it soon"
        if test -n "$stash"
            echo "  after it's committed: git stash drop "(string split ' ' -- $stash)[1]"   ($stash)"
        else
            echo "  after it's committed: drop its stash backup (git stash list)"
        end
    end
    if not contains -- --full $argv
        echo
        echo "Also run checks: conflict-done --full   (type-check + lint + tests)"
    end
end
