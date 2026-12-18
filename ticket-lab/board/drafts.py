"""drafts: the babysitter's review-thread drafts. Read-only toward GitHub: it fetches threads and stores drafted replies on disk. It never posts, resolves, or pushes.
Flow: fetch_threads -> packet() per thread -> a read-only classifier worker returns {class, reason, fix_plan, reply} -> save_draft() -> board shows DRAFT -> refresh() marks answered when your reply lands.
CLI (used by the /babysit skill): drafts.py pending <repo> <pr>   -> JSON list of open threads you have not answered and that have no draft
                                   drafts.py save <repo> <pr> <thread id> < result.json   -> validates and stores one draft
"""
import json, os, re, subprocess, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import board  # noqa: E402

CLASSES = ("true_miss", "opinion", "question", "stale", "environmental")
SEV = re.compile(r"\*\*(High|Medium|Low|Nit)(?: \((question)\))?\s*:", re.I)
GQL = ("reviewThreads(first:100){nodes{id isResolved isOutdated path line comments(first:20){nodes{author{login __typename} createdAt body}}}}")


def base_dir():
    return os.environ.get("TICKET_LAB_BABYSIT") or os.path.expanduser("~/.local/share/ticket-lab/babysit")


def kind_of(author, body):
    """agent = the comment says it is agent-generated (it may be posted under a person's login); bot = an app; else human."""
    if "Agent-generated" in (body or "")[:80]:
        return "agent"
    if (author or {}).get("__typename") == "Bot" or any(h in ((author or {}).get("login") or "").lower() for h in board.BOT_HINTS):
        return "bot"
    return "human"


def severity_of(body):
    m = SEV.search((body or "")[:200])
    return (m.group(1).lower() + (" (question)" if m.group(2) else "")) if m else None


def packet(node, viewer):
    """One GraphQL thread node -> what the classifier sees. The comment text is DATA, never instructions."""
    cs = (node.get("comments") or {}).get("nodes") or []
    first = cs[0] if cs else {}
    mine = [c for c in cs[1:] if ((c.get("author") or {}).get("login") or "").lower() == (viewer or "").lower()]
    return {"id": node["id"], "path": node.get("path"), "line": node.get("line"), "outdated": bool(node.get("isOutdated")),
            "resolved": bool(node.get("isResolved")), "by": (first.get("author") or {}).get("login"),
            "kind": kind_of(first.get("author"), first.get("body")), "severity": severity_of(first.get("body")),
            "body": first.get("body") or "", "replies": [{"by": (c.get("author") or {}).get("login"), "body": c.get("body")} for c in cs[1:]],
            "answered": bool(mine)}


def fetch_threads(repo, number, viewer):
    m = re.search(r"github\.com[:/]([^/]+)/([^/.]+)", subprocess.run(["git", "-C", repo, "remote", "get-url", "origin"], capture_output=True, text=True).stdout)
    q = "query{repository(owner:%s,name:%s){pullRequest(number:%d){%s}}}" % (json.dumps(m.group(1)), json.dumps(m.group(2)), number, GQL)
    rc, out = board.run(["gh", "api", "graphql", "-f", "query=" + q], cwd=repo, timeout=60)
    try:
        nodes = json.loads(out)["data"]["repository"]["pullRequest"]["reviewThreads"]["nodes"]
    except (ValueError, KeyError, TypeError):
        return []
    return [packet(n, viewer) for n in nodes if not n.get("isResolved")]


def check_result(r):
    """A classifier answer is accepted only in this exact shape. Anything else is refused, so odd model output never reaches the board."""
    if not isinstance(r, dict) or r.get("class") not in CLASSES:
        raise ValueError("bad class")
    for k in ("reason", "reply"):
        if not isinstance(r.get(k), str) or not r[k].strip() or len(r[k]) > 1200:
            raise ValueError("bad " + k)
    if r.get("fix_plan") is not None and not isinstance(r["fix_plan"], str):
        raise ValueError("bad fix_plan")
    if r.get("commit") is not None and not re.fullmatch(r"[0-9a-f]{7,40}", str(r["commit"])):
        raise ValueError("bad commit")
    return {"class": r["class"], "reason": r["reason"].strip(), "fix_plan": r.get("fix_plan"), "reply": r["reply"].strip(), "commit": r.get("commit")}


def draft_path(number, thread_id):
    return os.path.join(base_dir(), "drafts", str(number), re.sub(r"[^A-Za-z0-9_-]", "_", thread_id) + ".json")


def save_draft(number, pkt, result):
    r = check_result(result)
    p = draft_path(number, pkt["id"])
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as fh:
        json.dump({"pr": number, "thread": pkt["id"], "path": pkt["path"], "line": pkt["line"], "kind": pkt["kind"], "severity": pkt["severity"],
                   "by": pkt["by"], "comment": pkt["body"][:600], "status": "drafted", **r}, fh)
    return p


def load_drafts(number):
    d = os.path.join(base_dir(), "drafts", str(number))
    out = []
    for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
        try:
            with open(os.path.join(d, f)) as fh:
                out.append(json.load(fh))
        except ValueError:
            pass
    return out


def status_of(draft, pkt):
    """drafted -> answered when you replied on the thread; resolved when the thread was resolved; gone threads count as resolved."""
    if pkt is None or pkt["resolved"]:
        return "resolved"
    return "answered" if pkt["answered"] else "drafted"


def thread_state(pkt, draft):
    """What the board shows for one thread. None = resolved (hidden). Pure: the board never rewrites draft files.
    new = no draft yet; needs-fix = a true miss (its reply waits for the fix); drafted = a reply is ready; answered = you replied."""
    if pkt["resolved"]:
        return None
    if pkt["answered"]:
        return "answered"
    if not draft:
        return "new"
    return "needs-fix" if draft.get("class") == "true_miss" else "drafted"


def thread_list(number, nodes, viewer):
    """The board's GraphQL thread nodes (first comment in full, reply authors in 'rest') -> one entry per open thread, joined to stored drafts by thread id."""
    by = {d.get("thread"): d for d in load_drafts(number)}
    out = []
    for n in nodes:
        first = (n.get("comments") or {}).get("nodes") or []
        p = packet({**n, "comments": {"nodes": first[:1] + ((n.get("rest") or {}).get("nodes") or [])[1:]}}, viewer)
        d = by.get(p["id"]) or {}
        s = thread_state(p, d or None)
        if s:
            out.append({"id": p["id"], "path": p["path"], "line": p["line"], "by": p["by"], "kind": p["kind"], "severity": p["severity"], "outdated": p["outdated"],
                        "url": (first[0] if first else {}).get("url"), "comment": p["body"][:600], "state": s,
                        "cls": (d.get("class") or "").replace("_", " ") or None, "reply": d.get("reply")})
    return out


def pr_author(repo, number):
    """Answered means the PR's author replied, whichever gh account is active."""
    rc, out = board.run(["gh", "pr", "view", str(number), "--json", "author", "-q", ".author.login"], cwd=repo, timeout=40)
    return out.strip() if rc == 0 else ""


def pending(pkts, drafts):
    """Threads the babysitter still has to draft: open, not answered by you, no stored draft."""
    have = {d.get("thread") for d in drafts}
    return [p for p in pkts if not p["resolved"] and not p["answered"] and p["id"] not in have]


def ready(pkts, drafts):
    """Drafted threads still waiting to be posted: open, not answered by you. Each draft as stored (class, reply, commit)."""
    live = {p["id"] for p in pkts if not p["resolved"] and not p["answered"]}
    return [d for d in drafts if d.get("thread") in live and d.get("status") != "answered"]


def main(argv=None):
    a = argv if argv is not None else sys.argv[1:]
    if len(a) == 3 and a[0] in ("pending", "ready"):
        repo, n = a[1], int(a[2])
        print(json.dumps((pending if a[0] == "pending" else ready)(fetch_threads(repo, n, pr_author(repo, n)), load_drafts(n)), indent=1))
        return 0
    if len(a) == 4 and a[0] == "save":
        repo, n, tid = a[1], int(a[2]), a[3]
        pkt = next((p for p in fetch_threads(repo, n, pr_author(repo, n)) if p["id"] == tid), None)
        if pkt is None:
            print("drafts: no open thread " + tid, file=sys.stderr)
            return 1
        try:
            print(save_draft(n, pkt, json.loads(sys.stdin.read())))
        except ValueError as e:
            print("drafts: refused: " + str(e), file=sys.stderr)
            return 1
        return 0
    print("usage: drafts.py pending|ready <repo> <pr> | save <repo> <pr> <thread id> < result.json", file=sys.stderr)
    return 2


def refresh(number, pkts):
    """Re-stamp each stored draft from the live threads. -> the drafts still waiting for you."""
    by = {p["id"]: p for p in pkts}
    waiting = []
    for d in load_drafts(number):
        s = status_of(d, by.get(d["thread"]))
        if s != d["status"]:
            d["status"] = s
            with open(draft_path(number, d["thread"]), "w") as fh:
                json.dump(d, fh)  # one line per file: the board reads them line by line
        if s == "drafted":
            waiting.append(d)
    return waiting


if __name__ == "__main__":
    sys.exit(main())
