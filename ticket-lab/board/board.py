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
        return wt["agent_state"]  # planning, building, verifying, proved, or done (ended without a PR)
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


CARD_TYPES = {"decision", "access", "conflict", "design-comment", "approval", "note", "waiting", "unproven"}
ANSWER_RE = re.compile(r"^[A-Za-z0-9]{1,24}$")  # typed into the agent's terminal by the board: letters and digits only
AGENT_STATES = {"planning", "building", "verifying", "proved", "done"}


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
            card = {"type": "unproven", "title": "says proved, but " + why, "recommend": None, "alternative": None, "answer": None, "context": []}
    _, st = run(["git", "-C", path, "status", "--porcelain"])
    _, last = run(["git", "-C", path, "log", "-1", "--format=%H%x1f%ct%x1f%s"])  # one process, not three
    head, _, rest = last.partition("\x1f")
    ct, _, subject = rest.partition("\x1f")
    rc, ahead = run(["git", "-C", path, "rev-list", "--count", f"origin/{base}..HEAD"])
    rc2, unp = run(["git", "-C", path, "rev-list", "--count", "@{u}..HEAD"])
    return {
        "repo": os.path.basename(repo), "repo_path": repo, "path": path,
        "head": head, "branch": branch,
        "jira": ticket_parts(branch)[0], "ticket": ticket_key(branch), "dirty": bool(st),
        "ahead": int(ahead) if rc == 0 and ahead.isdigit() else 0,
        "unpushed": int(unp) if rc2 == 0 and unp.isdigit() else None,  # None: no upstream
        "subject": subject if (ahead.isdigit() and int(ahead) > 0) or not ahead.isdigit() else "",  # only when the branch has commits of its own (else it is the base's)
        "managed": os.path.isdir(os.path.join(path, ".ticket")),  # the ticket tools have touched this worktree
        "age_days": int((time.time() - int(ct)) / 86400) if ct.isdigit() else None,
        "pr": None, "card": card, "needs_you": card["title"] if card else None, "agent_state": state,
    }


PR_FIELDS = "number,state,isDraft,url,title,reviewDecision,statusCheckRollup,headRefOid,headRefName"


def pr_from(p):
    states = [c.get("conclusion") or c.get("state") or "" for c in p.get("statusCheckRollup") or []]
    checks = ("" if "statusCheckRollup" not in p else "FAILING" if any(s in ("FAILURE", "ERROR", "TIMED_OUT", "CANCELLED") for s in states)
              else "PENDING" if any(s in ("", "PENDING", "IN_PROGRESS", "QUEUED") for s in states)
              else "PASSING" if states else "NONE")
    return {"number": p["number"], "state": p["state"], "isDraft": p["isDraft"], "url": p["url"],
            "title": p.get("title") or "", "review": p.get("reviewDecision") or "", "checks": checks,
            "head": p.get("headRefOid")}


PR_CHEAP = "number,state,isDraft,url,title,headRefOid,headRefName"  # reviewDecision and statusCheckRollup are what make gh slow (measured 1.4s without, 5.8s with the first, 11s+ with the second, for 200 PRs)


def _gh_list(repo, state, limit, fields):
    rc, out = run(["gh", "pr", "list", "--state", state, "--limit", str(limit), "--json", fields], cwd=repo, timeout=90)
    try:
        return json.loads(out) if rc == 0 and out else []
    except ValueError:
        return []


def prs_by_branch(repo):
    """{head branch: pr} for the newest 200 PRs of a repo in one gh call (not one per worktree), without check results."""
    m = {}
    try:
        for p in _gh_list(repo, "all", 200, PR_CHEAP):  # newest first: the first PR seen for a branch wins
            m.setdefault(p["headRefName"], pr_from(p))
    except KeyError:
        pass
    return m


def with_checks(repo, pr):
    """CI state for one open PR (its own gh call; only the few PRs that have a local worktree pay for it)."""
    rc, out = run(["gh", "pr", "view", str(pr["number"]), "--json", "statusCheckRollup,reviewDecision"], cwd=repo, timeout=60)
    try:
        d = json.loads(out) if rc == 0 and out else None
        if not d:
            return pr
        return {**pr, "review": d.get("reviewDecision") or "", "checks": pr_from({**pr, "statusCheckRollup": d.get("statusCheckRollup")})["checks"]}
    except (ValueError, KeyError, TypeError):
        return pr


BOT_HINTS = ("bot", "unblocked", "copilot", "qlty", "snyk", "sonar")
GQL_PR = ("number author{login} reviewDecision mergeable mergeStateStatus "
          "commits(last:1){nodes{commit{statusCheckRollup{state}}}} "
          "reviewThreads(first:100){nodes{id isResolved isOutdated path line comments(first:1){nodes{author{login __typename} body url}} rest:comments(first:20){nodes{author{login}}}}} "
          "reviewRequests(first:30){nodes{requestedReviewer{... on User{login} ... on Team{slug}}}}")
CHECKS_OF = {"SUCCESS": "PASSING", "FAILURE": "FAILING", "ERROR": "FAILING", "PENDING": "PENDING", "EXPECTED": "PENDING"}


def details_from_graphql(node, viewer=""):
    """One PR's GraphQL node -> the fields the board needs: review, checks, mergeable, mergeState, unresolved threads split human vs bot,
    and threadList (each open thread with its babysitter state; only when the node has its number)."""
    commits = (node.get("commits") or {}).get("nodes") or []
    rollup = ((commits[0] or {}).get("commit") or {}).get("statusCheckRollup") if commits else None
    human = bot = 0
    for t in (node.get("reviewThreads") or {}).get("nodes") or []:
        if t.get("isResolved"):
            continue
        a = (((t.get("comments") or {}).get("nodes") or [{}])[0] or {}).get("author") or {}
        login = (a.get("login") or "").lower()
        if a.get("__typename") == "Bot" or any(h in login for h in BOT_HINTS):
            bot += 1
        else:
            human += 1
    return {"review": node.get("reviewDecision") or "", "checks": CHECKS_OF.get(rollup["state"], "NONE") if rollup else "NONE",
            "mergeable": node.get("mergeable"), "mergeState": node.get("mergeStateStatus"), "threads": {"human": human, "bot": bot},
            "requested": [r.get("login") or r.get("slug") for r in ((x or {}).get("requestedReviewer") or {} for x in (node.get("reviewRequests") or {}).get("nodes") or []) if r.get("login") or r.get("slug")],
            **({"threadList": _drafts().thread_list(node["number"], (node.get("reviewThreads") or {}).get("nodes") or [], (node.get("author") or {}).get("login") or viewer)} if node.get("number") else {})}


def _drafts():
    import drafts  # late: drafts imports board
    return drafts


def open_details(repo, prs):
    """{pr number: details} for several open PRs of one repo in ONE gh call. {} on any failure: callers fall back to per-PR calls."""
    m = re.match(r"https://github\.com/([^/]+)/([^/]+)/pull/", prs[0]["url"]) if prs else None
    if not m:
        return {}
    q = "query{viewer{login} repository(owner:%s,name:%s){%s}}" % (json.dumps(m.group(1)), json.dumps(m.group(2)),
                                                     " ".join("p%d:pullRequest(number:%d){%s}" % (p["number"], p["number"], GQL_PR) for p in prs))
    rc, out = run(["gh", "api", "graphql", "-f", "query=" + q], cwd=repo, timeout=60)
    try:
        data = json.loads(out)["data"]
        repo_node, viewer = data["repository"], ((data.get("viewer") or {}).get("login") or "")
        return {p["number"]: details_from_graphql(repo_node["p%d" % p["number"]], viewer) for p in prs if repo_node.get("p%d" % p["number"])}
    except (ValueError, KeyError, TypeError):
        return {}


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
    return pr_from(prs[0])


def collect(roots, want_pr=True, show_all=False):
    jobs = []
    for repo in repos_under(roots):
        base = default_branch(repo)
        for wt in worktrees(repo):
            if os.path.realpath(wt["path"]) == os.path.realpath(repo) and not show_all:
                continue  # the main checkout is not in-flight work
            jobs.append((repo, wt, base))

    pr_maps = {}
    if want_pr:  # one gh call per repo, in parallel, instead of one per worktree
        repos = sorted({j[0] for j in jobs})
        with ThreadPoolExecutor(max_workers=8) as ex:
            pr_maps = dict(zip(repos, ex.map(prs_by_branch, repos)))

    # CI, review state, conflicts and unresolved threads for every open PR that has a worktree: one GraphQL call per repo, not one gh call per PR
    wanted = {}
    for repo, wt, base in jobs:
        p = pr_maps.get(repo, {}).get(wt.get("branch"))
        if p and p["state"] == "OPEN":
            wanted.setdefault(repo, {})[p["number"]] = p
    details = {}
    if want_pr and wanted:
        with ThreadPoolExecutor(max_workers=8) as ex:
            for repo, d in zip(wanted, ex.map(lambda r: open_details(r, list(wanted[r].values())), wanted)):
                details[repo] = d

    def one(j):
        repo, wt, base = j
        f = facts(repo, wt, base)
        if want_pr and f["branch"] and f["branch"] != base:
            f["pr"] = pr_maps.get(repo, {}).get(f["branch"])
            # not in the newest 200: ask for it by name, but only when the branch has something a PR could hold
            if f["pr"] is None and (f["ahead"] > 0 or f["dirty"]):
                f["pr"] = pr_for(repo, f["branch"])
            if f["pr"] and f["pr"]["state"] == "OPEN":
                d = details.get(repo, {}).get(f["pr"]["number"]) or open_details(repo, [f["pr"]]).get(f["pr"]["number"])  # found by branch name, outside the batch
                f["pr"] = {**f["pr"], **d} if d else with_checks(repo, f["pr"])
        if f["pr"]:  # a key added to the PR title after the branch was pushed
            f["jira"] = ticket_parts(f["branch"], f["pr"].get("title"))[0]
            if f["ticket"] == "-":
                f["ticket"] = f["jira"] or "-"
        f["stage"] = stage(f)
        return f

    with ThreadPoolExecutor(max_workers=12) as ex:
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
