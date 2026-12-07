#!/usr/bin/env python3
"""Cleanup: remove worktrees and local branches whose PR has merged. Dry-run unless --apply.

A worktree is removed only when ALL hold:
  - its PR is MERGED, and the branch tip equals the PR's final head commit (no work added after)
  - the worktree is clean and has no unpushed commits (an upstream must exist)
  - no open PR is stacked on its branch
  - no running process has it as its working directory
Remote branches are left alone unless --remote is given.
"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(__file__))
import board
from board import run


def busy_paths():
    """Directories that live processes use as their working directory."""
    rc, out = run(["lsof", "-d", "cwd", "-Fn"], timeout=60)
    return {os.path.realpath(l[1:]) for l in out.split("\n") if l.startswith("n/")} if rc in (0, 1) else None


def stacked_on(row):
    rc, out = run(["gh", "pr", "list", "--state", "open", "--base", row["branch"], "--json", "number"],
                  cwd=row["repo_path"], timeout=40)
    if rc != 0:
        return None  # cannot tell: treat as unsafe
    try:
        return len(json.loads(out)) > 0
    except ValueError:
        return None


def verdict(row, busy, stacked):
    """(ok, reason). Pure given the facts, so it can be tested without git or gh."""
    pr = row.get("pr")
    if not pr:
        return False, "no PR"
    if pr["state"] != "MERGED":
        return False, f"PR {pr['state'].lower()}"
    if row["dirty"]:
        return False, "uncommitted changes"
    if row["unpushed"] is None:
        return False, "no upstream branch"
    if row["unpushed"] > 0:
        return False, "unpushed commits"
    if not pr.get("head") or row["head"] != pr["head"]:
        return False, "branch moved since the PR's final commit"
    if stacked is None:
        return False, "could not check for stacked PRs"
    if stacked:
        return False, "an open PR is stacked on it"
    if busy is None:
        return False, "could not check for running processes"
    if any(p == os.path.realpath(row["path"]) or p.startswith(os.path.realpath(row["path"]) + os.sep) for p in busy):
        return False, "a running process is using it"
    return True, "merged and clean"


def remove(row, remote):
    repo, path, br = row["repo_path"], row["path"], row["branch"]
    steps = []
    rc, out = run(["git", "-C", repo, "worktree", "remove", path])  # no --force: git refuses if dirty
    steps.append(("worktree", rc == 0, out))
    if rc != 0:
        return steps
    # squash/rebase merges leave the branch "unmerged" to git; the tip==PR head check above is the proof.
    rc, out = run(["git", "-C", repo, "branch", "-D", br])
    steps.append(("branch", rc == 0, out))
    if remote:
        rc, out = run(["git", "-C", repo, "push", "origin", "--delete", br], timeout=60)
        steps.append(("remote", rc == 0, out))
    return steps


def main(argv=None):
    ap = argparse.ArgumentParser(prog="cleanup")
    ap.add_argument("--roots", default=os.environ.get("BOARD_ROOTS", "~/work,~/play,~/spike"))
    ap.add_argument("--apply", action="store_true", help="actually remove (default: dry run)")
    ap.add_argument("--remote", action="store_true", help="also delete the remote branch (a push)")
    ap.add_argument("--only", default="", help="limit to repos whose name contains this")
    a = ap.parse_args(argv)
    rows = [r for r in board.collect(a.roots.split(",")) if a.only in r["repo"]]
    merged = [r for r in rows if r["pr"] and r["pr"]["state"] == "MERGED"]
    busy = busy_paths()
    plan, skipped = [], {}
    for r in merged:
        ok, why = verdict(r, busy, stacked_on(r))
        (plan.append(r) if ok else skipped.setdefault(why, []).append(r))
    print(("APPLYING" if a.apply else "DRY RUN (nothing will change)") + f": {len(plan)} of {len(merged)} merged worktrees are safe to remove")
    for r in plan:
        print(f"  remove  {r['repo']:<18} {r['branch']:<40} #{r['pr']['number']}  {r['path']}")
    for why, rs in skipped.items():
        for r in rs:
            print(f"  skip    {r['repo']:<18} {r['branch']:<40} {why}")
    if not a.apply:
        print("\nRe-run with --apply to remove the lines marked 'remove'." + (" Remote branches are untouched." if not a.remote else ""))
        return 0
    bad = 0
    for r in plan:
        for what, ok, out in remove(r, a.remote):
            print(f"  {'ok  ' if ok else 'FAIL'}    {what:<9} {r['repo']}/{r['branch']}" + ("" if ok else f": {out}"))
            bad += not ok
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
