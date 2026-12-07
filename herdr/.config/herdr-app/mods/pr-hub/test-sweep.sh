#!/bin/sh
# Check for pr-sweep: removes only a clean, detached, unlocked, unused <repo>.pr-<n>; keeps the rest. Throwaway repo, touches nothing else.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
mkdir -p "$t/work/r" "$t/work/.worktrees"; cd "$t/work/r"
git init -q; git -c user.name=t -c user.email=t@t commit -q --allow-empty -m init
w="$t/work/.worktrees"
git worktree add -q --detach "$w/r.pr-1"                 # orphan: must go
git worktree add -q --detach "$w/r.pr-2"; echo x > "$w/r.pr-2/new.txt"   # untracked only: goes
git worktree add -q --detach "$w/r.pr-3"; git worktree lock "$w/r.pr-3"   # locked: stays
git worktree add -q -b feature "$w/r.pr-4"               # on a branch: stays
git worktree add -q --detach "$w/r.pr-5"; (cd "$w/r.pr-5" && sleep 30 & echo $! > "$t/pid"; wait) &   # in use: stays
git worktree add -q --detach "$w/r.other"                # not named pr-<n>: stays
sleep 1
PR_SWEEP_ROOTS="$t/work" sh "$here/pr-sweep" >/dev/null
gone() { [ ! -e "$w/$1" ] || { echo "FAIL: $1 should be gone"; exit 1; }; }
kept() { [ -e "$w/$1" ] || { echo "FAIL: $1 should be kept"; exit 1; }; }
gone r.pr-1; gone r.pr-2; kept r.pr-3; kept r.pr-4; kept r.pr-5; kept r.other
kill "$(cat "$t/pid")" 2>/dev/null || true
echo "pr-sweep ok"
