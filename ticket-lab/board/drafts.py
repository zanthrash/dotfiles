"""drafts: the babysitter's review-thread drafts. Read-only toward GitHub: it fetches threads and stores drafted replies on disk. It never posts, resolves, or pushes.
Flow: fetch_threads -> packet() per thread -> a read-only classifier worker returns {class, reason, fix_plan, reply} -> save_draft() -> board shows DRAFT -> refresh() marks answered when your reply lands.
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
    return {"class": r["class"], "reason": r["reason"].strip(), "fix_plan": r.get("fix_plan"), "reply": r["reply"].strip()}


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
