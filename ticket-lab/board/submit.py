#!/usr/bin/env python3
"""Helpers for the submit stage. JSON on stdout; failures exit 1 with {"error": ...}. Nothing here pushes or talks to Jira.

  submit-tools last-key <repo>            Jira key of the most recent branch (else PR title) in the repo, or null
  submit-tools apply-key <worktree> KEY   rename the branch to KEY-<branch>; refuses once the branch has an upstream
  submit-tools base <worktree>            the branch a PR should target: the one unmerged blocker branch this work sits on, else the default branch
"""
import json, os, re, sys

sys.path.insert(0, os.path.dirname(__file__))
from board import run, default_branch, ticket_parts  # noqa: E402
from ready import branch_ids, find_maps, load_tickets  # noqa: E402

KEY_RE = re.compile(r"^[A-Z][A-Z0-9]+-\d+$")


def git(repo, *args):
    return run(["git", "-C", repo, *args])


def common_repo(worktree):
    """The main checkout that owns this worktree."""
    rc, out = git(worktree, "rev-parse", "--path-format=absolute", "--git-common-dir")
    return os.path.dirname(out) if rc == 0 else worktree


def last_key(repo):
    """Most recent real key. A branch whose tip is the default branch's tip has no work of its own (a placeholder), so it is skipped."""
    default = default_branch(repo)
    _, base_tip = git(repo, "rev-parse", "--verify", "--quiet", default)
    _, out = git(repo, "for-each-ref", "--sort=-committerdate", "--format=%(refname:short) %(objectname)", "refs/heads", "refs/remotes/origin")
    for line in out.splitlines():
        name, _, sha = line.partition(" ")
        if sha == base_tip:
            continue
        jira = ticket_parts(re.sub(r"^origin/", "", name))[0]
        if jira:
            return jira
    rc, prs = run(["gh", "pr", "list", "--state", "all", "--limit", "20", "--json", "title"], cwd=repo, timeout=40)
    if rc == 0 and prs:
        try:
            for p in json.loads(prs):
                jira = ticket_parts(None, p.get("title"))[0]
                if jira:
                    return jira
        except ValueError:
            pass
    return None


def apply_key(worktree, key):
    if not KEY_RE.match(key or ""):
        return {"error": f'"{key}" is not a Jira key like PROJ-123'}
    _, branch = git(worktree, "rev-parse", "--abbrev-ref", "HEAD")
    if not branch or branch == "HEAD":
        return {"error": "detached HEAD: nothing to rename"}
    have = ticket_parts(branch)[0]
    if have == key:
        return {"branch": branch, "renamed": False, "reason": "branch already carries this key"}
    if have:
        return {"error": f"branch already carries {have}; not replacing it with {key}"}
    if git(worktree, "rev-parse", "--verify", "--quiet", "@{u}")[0] == 0:
        return {"branch": branch, "renamed": False, "reason": "branch has an upstream; put the key in the PR title only"}
    new = f"{key}-{branch}"
    if git(worktree, "check-ref-format", "--branch", new)[0] != 0:
        return {"error": f'"{new}" is not a valid branch name'}
    if git(worktree, "show-ref", "--verify", "--quiet", f"refs/heads/{new}")[0] == 0:
        return {"error": f"branch {new} already exists"}
    rc, out = git(worktree, "branch", "-m", branch, new)
    return {"error": out or "git branch -m failed"} if rc != 0 else {"branch": new, "renamed": True, "was": branch}


def pr_base(worktree):
    repo = common_repo(worktree)
    default = default_branch(repo)
    _, branch = git(worktree, "rev-parse", "--abbrev-ref", "HEAD")
    tid = branch_ids(branch or "")
    out = {"base": default, "parent": None}
    maps = find_maps(repo)
    if not tid or len(maps) != 1:
        return out
    t = next((x for x in load_tickets(maps[0]) if x["id"] == tid), None)
    base_ref = f"origin/{default}" if git(repo, "rev-parse", "--verify", "--quiet", f"origin/{default}")[0] == 0 else default
    _, names = git(repo, "for-each-ref", "--format=%(refname:short)", "refs/heads")
    parents = []
    for b in (t["blocked_by"] if t else []):
        for name in names.splitlines():
            if branch_ids(name) != b or name == branch:
                continue
            on_base = git(repo, "merge-base", "--is-ancestor", name, base_ref)[0] == 0
            under_me = git(worktree, "merge-base", "--is-ancestor", name, "HEAD")[0] == 0
            if under_me and not on_base:
                parents.append((b, name))
    if len(parents) == 1:
        out = {"base": parents[0][1], "parent": parents[0][0]}
    elif len(parents) > 1:
        out["error"] = "more than one unmerged blocker branch under this work: " + ", ".join(p[1] for p in parents)
    return out


def main(argv):
    cmd, args = (argv[0] if argv else ""), argv[1:]
    if cmd == "last-key" and len(args) == 1:
        res = {"key": last_key(args[0])}
    elif cmd == "apply-key" and len(args) == 2:
        res = apply_key(args[0], args[1])
    elif cmd == "base" and len(args) == 1:
        res = pr_base(args[0])
    else:
        res = {"error": "usage: submit-tools last-key <repo> | apply-key <worktree> KEY | base <worktree>"}
    print(json.dumps(res))
    sys.exit(1 if "error" in res else 0)


if __name__ == "__main__":
    main(sys.argv[1:])
