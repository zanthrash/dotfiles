#!/usr/bin/env python3
"""Board: what is in flight across repos, computed live from git, gh and worktrees. Read-only.

Usage: board [--roots DIR,...] [--no-pr] [--json] [--all]
"""
import argparse, json, os, re, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

STALE_DAYS = 30
# Branch names: [JIRA-KEY-][ticket-NN-]slug. The Jira key (PROJ-123) is for product tracking and may be shared by
# many PRs; the local id (ticket-NN, from .scratch) is the unit for dependency and done checks. Either may be absent.
JIRA_RE = re.compile(r"^([A-Z][A-Z0-9]+-\d+)(?![0-9A-Za-z])")
LOCAL_RE = re.compile(r"^(ticket-\d+)(?![0-9A-Za-z])")
TITLE_JIRA_RE = re.compile(r"^\s*\[?([A-Z][A-Z0-9]+-\d+)\b")


def run(args, cwd=None, timeout=30):
    try:
        r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, r.stdout.strip()
    except (OSError, subprocess.TimeoutExpired):
        return 1, ""


def ticket_parts(branch, pr_title=None):
    """(jira, local) from a branch name; the PR title's leading key fills in a missing Jira key (key added after the push)."""
    rest = branch or ""
    m = JIRA_RE.match(rest)
    jira = m.group(1) if m else None
    if m:
        rest = rest[m.end():].lstrip("-")
    m = LOCAL_RE.match(rest)
    local = m.group(1) if m else None
    if jira is None and pr_title:
        t = TITLE_JIRA_RE.match(pr_title)
        jira = t.group(1) if t else None
    return jira, local


def ticket_key(branch):
    """The unit a row is about: the local ticket if there is one, else the Jira key, else '-'."""
    jira, local = ticket_parts(branch)
    return local or jira or "-"


def stage(wt):
    """One word for where a worktree is. Pure function of the facts gathered."""
    pr = wt.get("pr")
    if wt.get("needs_you") and not (pr and pr["state"] in ("MERGED", "CLOSED")):
        return "needs you"
    clean = not wt["dirty"] and wt["unpushed"] in (0, None)
    if pr:
        if pr["state"] == "MERGED":
            return "merged: safe to remove" if clean else "merged: has local work"
        if pr["state"] == "CLOSED":
            return "closed"
        if pr["isDraft"]:
            return "draft PR"
        if pr["checks"] == "FAILING":
            return "PR: CI failing"
        if pr["review"] == "CHANGES_REQUESTED":
            return "PR: changes requested"
        if pr["review"] == "APPROVED":
            return "PR: approved"
        return "PR: in review"
    if wt.get("agent_state"):
        return wt["agent_state"]
    if wt["age_days"] is not None and wt["age_days"] > STALE_DAYS:
        return "stale"
    if wt["dirty"] or wt["ahead"]:
        return "building"
    return "empty"


def repos_under(roots):
    for root in roots:
        root = os.path.expanduser(root)
        if not os.path.isdir(root):
            continue
        for name in sorted(os.listdir(root)):
            p = os.path.join(root, name)
            if not name.startswith(".") and os.path.isdir(os.path.join(p, ".git")):
                yield p


def default_branch(repo):
    rc, out = run(["git", "-C", repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
    return out.split("/", 1)[1] if rc == 0 and "/" in out else "main"


def worktrees(repo):
    rc, out = run(["git", "-C", repo, "worktree", "list", "--porcelain"])
    cur, items = {}, []
    for line in (out + "\n").split("\n"):
        if not line:
            if cur:
                items.append(cur)
            cur = {}
        elif line.startswith("worktree "):
            cur["path"] = line[9:]
        elif line.startswith("branch refs/heads/"):
            cur["branch"] = line[18:]
        elif line == "detached":
            cur["branch"] = None
    return items


CARD_TYPES = {"decision", "access", "conflict", "design-comment", "approval", "note"}
ANSWER_RE = re.compile(r"^[A-Za-z0-9]{1,24}$")  # typed into the agent's terminal by the board: letters and digits only
AGENT_STATES = {"planning", "building", "verifying", "proved"}


def read_card(path):
    """The human-needed card an agent left: <worktree>/.ticket/card.json (type, title, recommend, alternative, answer),
    else the older one-line .ticket/needs-you. None when neither. Agent-written, so every field is clipped and checked."""
    d = os.path.join(path, ".ticket")
    try:
        with open(os.path.join(d, "card.json")) as f:
            c = json.load(f)
        title = str(c.get("title", "")).strip()[:120]
        if title:
            ans = str(c.get("answer", ""))
            return {"type": c.get("type") if c.get("type") in CARD_TYPES else "note", "title": title,
                    "recommend": str(c.get("recommend", ""))[:200] or None, "alternative": str(c.get("alternative", ""))[:200] or None,
                    "answer": ans if ANSWER_RE.match(ans) else None,
                    "context": [str(x)[:160] for x in (c["context"] if isinstance(c.get("context"), list) else [c.get("context")] if c.get("context") else [])][:8]}
    except (OSError, ValueError, AttributeError):
        pass
    try:
        with open(os.path.join(d, "needs-you")) as f:
            line = f.readline().strip()[:120]
        return {"type": "note", "title": line, "recommend": None, "alternative": None, "answer": None, "context": []} if line else None
    except OSError:
        return None


def fingerprint(path):
    """Identity of the code a proof ran against: HEAD plus the uncommitted diff. Same recipe as lib/prove.mjs."""
    import hashlib
    head = subprocess.run(["git", "-C", path, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    diff = subprocess.run(["git", "-C", path, "diff", "HEAD"], capture_output=True).stdout
    return hashlib.sha1(head.encode() + b"\n" + diff).hexdigest()


def proof_ok(path):
    """(ok, why): did a proof run (or an n/a with a reason) cover exactly this code? Self-reported state never counts."""
    try:
        with open(os.path.join(path, ".ticket", "proof", "result.json")) as f:
            r = json.load(f)
    except (OSError, ValueError):
        return False, "no proof run"
    if r.get("status") not in ("proven", "n/a"):
        return False, "proof said " + str(r.get("status"))
    if r.get("fingerprint") != fingerprint(path):
        return False, "proof is stale: code changed since"
    return True, ""


def agent_state(path):
    """One word an agent keeps current in <worktree>/.ticket/state: planning, building, verifying, proved."""
    try:
        with open(os.path.join(path, ".ticket", "state")) as f:
            w = f.readline().strip().lower()
        return w if w in AGENT_STATES else None
    except OSError:
        return None


def facts(repo, wt, base):
    path, branch = wt["path"], wt.get("branch")
    card = read_card(path)
    state = agent_state(path)
    if state == "proved" and not card:  # "proved" is a claim; the board wants the evidence
        ok, why = proof_ok(path)
        if not ok:
            card = {"type": "note", "title": "says proved, but " + why, "recommend": None, "alternative": None, "answer": None, "context": []}
    _, st = run(["git", "-C", path, "status", "--porcelain"])
    _, ct = run(["git", "-C", path, "log", "-1", "--format=%ct"])
    _, subject = run(["git", "-C", path, "log", "-1", "--format=%s"])
    rc, ahead = run(["git", "-C", path, "rev-list", "--count", f"origin/{base}..HEAD"])
    rc2, unp = run(["git", "-C", path, "rev-list", "--count", "@{u}..HEAD"])
    return {
        "repo": os.path.basename(repo), "repo_path": repo, "path": path,
        "head": run(["git", "-C", path, "rev-parse", "HEAD"])[1], "branch": branch,
        "jira": ticket_parts(branch)[0], "ticket": ticket_key(branch), "dirty": bool(st),
        "ahead": int(ahead) if rc == 0 and ahead.isdigit() else 0,
        "unpushed": int(unp) if rc2 == 0 and unp.isdigit() else None,  # None: no upstream
        "subject": subject,  # the last commit's subject line
        "age_days": int((time.time() - int(ct)) / 86400) if ct.isdigit() else None,
        "pr": None, "card": card, "needs_you": card["title"] if card else None, "agent_state": state,
    }


def pr_for(repo, branch):
    rc, out = run(["gh", "pr", "list", "--state", "all", "--head", branch, "--limit", "1", "--json",
                   "number,state,isDraft,url,title,reviewDecision,statusCheckRollup,headRefOid"], cwd=repo, timeout=40)
    if rc != 0 or not out:
        return None
    try:
        prs = json.loads(out)
    except ValueError:
        return None
    if not prs:
        return None
    p = prs[0]
    states = [c.get("conclusion") or c.get("state") or "" for c in p.get("statusCheckRollup") or []]
    checks = ("FAILING" if any(s in ("FAILURE", "ERROR", "TIMED_OUT", "CANCELLED") for s in states)
              else "PENDING" if any(s in ("", "PENDING", "IN_PROGRESS", "QUEUED") for s in states)
              else "PASSING" if states else "NONE")
    return {"number": p["number"], "state": p["state"], "isDraft": p["isDraft"], "url": p["url"],
            "title": p.get("title") or "", "review": p.get("reviewDecision") or "", "checks": checks,
            "head": p.get("headRefOid")}


def collect(roots, want_pr=True, show_all=False):
    jobs = []
    for repo in repos_under(roots):
        base = default_branch(repo)
        for wt in worktrees(repo):
            if os.path.realpath(wt["path"]) == os.path.realpath(repo) and not show_all:
                continue  # the main checkout is not in-flight work
            jobs.append((repo, wt, base))

    def one(j):
        repo, wt, base = j
        f = facts(repo, wt, base)
        if want_pr and f["branch"] and f["branch"] != base:
            f["pr"] = pr_for(repo, f["branch"])
        if f["pr"]:  # a key added to the PR title after the branch was pushed
            f["jira"] = ticket_parts(f["branch"], f["pr"].get("title"))[0]
            if f["ticket"] == "-":
                f["ticket"] = f["jira"] or "-"
        f["stage"] = stage(f)
        return f

    with ThreadPoolExecutor(max_workers=8) as ex:
        return sorted(ex.map(one, jobs), key=lambda f: (f["jira"] is None, f["jira"] or "", f["repo"], f["ticket"], f["age_days"] or 0))


def render(rows):
    if not rows:
        return "nothing in flight"
    cols = ["jira", "repo", "ticket", "branch", "stage", "PR", "CI", "age", "flags"]
    table = []
    for r in rows:
        pr = r["pr"]
        flags = ",".join(x for x in ["dirty" if r["dirty"] else "", "unpushed" if r["unpushed"] else "",
                                     "no-upstream" if r["unpushed"] is None and r["ahead"] else ""] if x)
        table.append([r["jira"] or "-", r["repo"], r["ticket"], r["branch"] or "(detached)", r["stage"],
                      f"#{pr['number']}" if pr else "-", pr["checks"].lower() if pr else "-",
                      f"{r['age_days']}d" if r["age_days"] is not None else "?", flags or "-"])
    w = [max(len(c), *(len(t[i]) for t in table)) for i, c in enumerate(cols)]
    line = lambda row: "  ".join(v.ljust(w[i]) for i, v in enumerate(row)).rstrip()
    return "\n".join([line(cols)] + [line(t) for t in table])


def main(argv=None):
    ap = argparse.ArgumentParser(prog="board")
    ap.add_argument("--roots", default=os.environ.get("BOARD_ROOTS", "~/work,~/play,~/spike"))
    ap.add_argument("--no-pr", action="store_true", help="skip GitHub lookups (offline, fast)")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--all", action="store_true", help="include main checkouts")
    a = ap.parse_args(argv)
    rows = collect(a.roots.split(","), want_pr=not a.no_pr, show_all=a.all)
    print(json.dumps(rows, indent=2) if a.json else render(rows))


if __name__ == "__main__":
    main()
