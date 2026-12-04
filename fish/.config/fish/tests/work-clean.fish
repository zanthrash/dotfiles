#!/usr/bin/env -S fish --no-config
# Fixture test for `work clean`. Builds throwaway repos + worktrees in a temp dir, fakes gh and claude,
# feeds answers on stdin, then checks what's left. Touches nothing outside the temp dir.
#   fish --no-config ~/.config/fish/tests/work-clean.fish        (KEEP=1 to leave the temp dir for a look)
source (status dirname)/../functions/__work_clean.fish

set -g fails 0
function check -a msg
    set -l st $status
    if test $st -eq 0
        echo "ok   $msg"
    else
        echo "FAIL $msg"
        set fails (math $fails + 1)
    end
end

# ── pure classification ──
test (__work_classify 1 0 0) = open; check "classify: open PR"
test (__work_classify "" 0 0) = open; check "classify: gh unknown -> kept as open"
test (__work_classify 0 1 0) = merged-gh; check "classify: squash merge via GitHub"
test (__work_classify 0 0 1) = merged-git; check "classify: plain git merge"
test (__work_classify 0 0 0) = abandoned; check "classify: abandoned"

# ── fixture ── (git commit here only touches temp repos)
set -g T (path resolve (mktemp -d))
function g
    git -c user.name=fx -c user.email=fx@example.invalid -c commit.gpgsign=false -c core.hooksPath=/dev/null $argv >/dev/null 2>&1
end
function mkrepo -a name dest
    g init -q --bare -b main $T/remotes/$name.git
    g clone -q $T/remotes/$name.git $dest
    echo hi >$dest/README
    g -C $dest add README
    g -C $dest commit -qm init
    g -C $dest push -q -u origin main
    g -C $dest remote set-head origin main
end
function wt -a repo dir branch # new worktree with one commit, pushed
    g -C $repo worktree add -q -b $branch $dir origin/main
    echo $branch >$dir/$branch.txt
    g -C $dir add .
    g -C $dir commit -qm "work on $branch"
    test "$argv[4]" = nopush; or g -C $dir push -q origin $branch  # no upstream: `branch -d` then checks main, like after a squash
end

set -l app $T/work/app
mkrepo app $app
set -l W $T/work/.worktrees
wt $app $W/a-open feat-open
wt $app $W/b-squash feat-squash
wt $app $W/c-git feat-git
g -C $app merge -q --no-ff -m "merge feat-git" feat-git
g -C $app push -q origin main
wt $app $W/d-abandon feat-abandon
wt $app $W/e-dirty feat-dirty
echo wip >$W/e-dirty/wip.txt
wt $app $W/f-unpushed feat-unpushed nopush
wt $app $W/g-fail feat-fail
wt $app $W/h-here feat-here
mkrepo lib $T/extra/lib # extra scan dir, outside "work"
wt $T/extra/lib $T/extra/wt-lib feat-extra

function gh # fake: --head <b> --state <s> -> count
    set -l b $argv[(math (contains -i -- --head $argv) + 1)]
    set -l s $argv[(math (contains -i -- --state $argv) + 1)]
    switch "$b:$s"
        case feat-open:open feat-squash:merged
            echo 1
        case '*'
            echo 0
    end
end
function claude # fake: fails for feat-fail, else a tiny note
    read -z -l in # (command cat) would not see the pipe inside a function
    string match -q '*feat-fail*' -- "$in"; and return 1
    echo "## Intent"
    echo "fixture intent"
end

set -g work_clean_roots $T/work $T/extra
set -g work_clean_inbox $T/inbox
mkdir -p $T/inbox

# Answers, in sorted order (extra/lib first, then work/app a..g; a-open asks nothing, h-here is skipped):
#   wt-lib: k | b-squash: r, -D y | c-git: r | d-abandon: p, -D y | e-dirty: r, refuse yes
#   f-unpushed: r, yes, -D y | g-fail: p (claude fails)
cd $W/h-here
printf '%s\n' k  r y  r  p y  r no  r yes y  p >$T/answers
__work_clean <$T/answers >$T/out 2>&1
cd $T

grep -q '── feat-open  (open)' $T/out; check "open PR shown as open"
grep -q 'open PR (or gh couldn.t tell), kept' $T/out; check "open PR says kept"
grep -q '── feat-squash  (merged-gh)' $T/out; check "squash merge classified via GitHub"
grep -q '── feat-git  (merged-git)' $T/out; check "plain merge classified via git"
grep -q '── feat-abandon  (abandoned)' $T/out; check "abandoned classified"
grep -A6 '── feat-dirty' $T/out | grep -q 'wip.txt'; check "dirty files listed"
grep -A6 '── feat-unpushed' $T/out | grep -q 'unpushed:'; check "unpushed commits listed"
grep -q '── feat-extra' $T/out; check "extra scan dir found"
grep -q 'skip, you are in it' $T/out; check "current worktree skipped"
not grep -q '── main' $T/out; check "main worktree never listed"

set -l wts (git -C $app worktree list)
set -l brs (git -C $app branch --format='%(refname:short)')
string match -q "*a-open*" $wts; and contains feat-open $brs; check "open PR worktree + branch kept"
not string match -q "*b-squash*" $wts; and not contains feat-squash $brs; check "squash: worktree + branch gone (-D after y)"
not string match -q "*c-git*" $wts; and not contains feat-git $brs; check "git-merged: worktree + branch gone"
not string match -q "*d-abandon*" $wts; and not contains feat-abandon $brs; check "abandoned: worktree + branch gone"
set -l note $T/inbox/*-parked-app-feat-abandon.md
test -s "$note[1]"; and grep -q '## Intent' $note[1]; check "parked note written"
string match -q "*e-dirty*" $wts; and test -e $W/e-dirty/wip.txt; check "dirty kept without typed yes"
not string match -q "*f-unpushed*" $wts; and not contains feat-unpushed $brs; check "unpushed removed after yes + y"
string match -q "*g-fail*" $wts; and contains feat-fail $brs; check "note failure: nothing removed"
test (count $T/inbox/*feat-fail*) -eq 0; check "note failure: no note file"
string match -q "*h-here*" $wts; check "current worktree untouched"
string match -q "*wt-lib*" (git -C $T/extra/lib worktree list); check "kept extra worktree"
set -l remote (git -C $app ls-remote --heads origin | string replace -r '.*refs/heads/' '')
contains feat-squash $remote; and contains feat-git $remote; and contains feat-abandon $remote; check "remote branches untouched"

if test $fails -gt 0; or set -q KEEP
    echo "output: $T/out   fixture: $T"
else
    rm -r $T # temp fixture only (from mktemp)
end
echo "fails: $fails"
test $fails -eq 0
