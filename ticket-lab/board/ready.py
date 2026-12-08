#!/usr/bin/env python3
"""Ready set for a graph-backed ticket source (.scratch). Read-only: never edits tickets or statuses.

Usage: ready REPO [--map NAME] [--json]

A ticket is `ready` when its Status is ready-for-agent, it has no branch yet, and every blocker is done.
Done means: the blocker's PR is MERGED (gh), or its branch is an ancestor of the base branch with its own commits
(a plain merge/fast-forward), or its file says Status: done/closed. Squash merges need gh to be seen as merged.
A ticket with exactly one unfinished blocker that is already in flight is `stackable` (depth at most 2, at most 3 PRs stacked on the same parent); anything else waits.
Ids are `ticket-NN`, scoped to one map, so a repo with several maps needs --map.
"""
import argparse, glob, json, os, re, sys

sys.path.insert(0, os.path.dirname(__file__))
from board import run, default_branch  # noqa: E402

READY_STATUS = "ready-for-agent"
DONE_STATUSES = {"done", "closed", "resolved"}
MAX_STACK_DEPTH = 2
MAX_STACK_SIBLINGS = 3  # PRs stacked directly on one unmerged PR, in flight and newly offered together


def parse_ticket(filename, text):
    m = re.match(r"(\d+)-", os.path.basename(filename))
    if not m:
        return None
    num = int(m.group(1))
    title = (re.search(r"^#\s*(?:\d+:\s*)?(.+)$", text, re.M) or [None, os.path.basename(filename)])[1].strip()
    st = re.search(r"^\*{0,2}Status:\*{0,2}\s*(.+)$", text, re.M)
    bl = re.search(r"^\*{0,2}Blocked by:\*{0,2}\s*(.+)$", text, re.M)
    blockers = [f"ticket-{int(n):02d}" for item in (bl.group(1).split(",") if bl else [])
                for n in re.findall(r"^\s*(\d+)\b", item)]
    return {"id": f"ticket-{num:02d}", "num": num, "title": title, "file": filename,
            "status": (st.group(1).strip().lower() if st else "unknown"), "blocked_by": blockers}


def find_maps(repo):
    return sorted(d for d in glob.glob(os.path.join(repo, ".scratch", "*")) if os.path.isdir(os.path.join(d, "issues")))


def load_tickets(map_dir):
    out = []
    for f in sorted(glob.glob(os.path.join(map_dir, "issues", "*.md"))):
        t = parse_ticket(f, open(f, encoding="utf-8").read())
        if t:
            out.append(t)
    return out


def classify(tickets, merged, inflight):
    """Pure. merged / inflight: sets of ticket ids. Returns rows with state in
    done | in-flight | ready | stackable | waiting | not-ready, in ticket order."""
    by_id = {t["id"]: t for t in tickets}
    done = set(merged) | {t["id"] for t in tickets if t["status"] in DONE_STATUSES}
    live = set(inflight) - done

    def depth(tid, seen=()):
        """How many unmerged PRs a branch for `tid` would sit on top of: 0 when all its blockers are done; None if it can't stack."""
        t = by_id.get(tid)
        if not t or tid in seen:
            return None
        open_ = [b for b in t["blocked_by"] if b not in done]
        if not open_:
            return 0
        if len(open_) == 1 and open_[0] in live:
            d = depth(open_[0], seen + (tid,))
            return None if d is None else d + 1
        return None

    slots = {}  # parent id -> stack places left
    for t in tickets:
        if t["id"] in live:
            for b in t["blocked_by"]:
                if b in live:
                    slots[b] = slots.get(b, MAX_STACK_SIBLINGS) - 1

    rows = []
    for t in sorted(tickets, key=lambda x: x["num"]):
        row = {"id": t["id"], "title": t["title"], "file": os.path.basename(t["file"]), "status": t["status"], "blocked_by": t["blocked_by"], "state": "", "on": None}
        open_ = [b for b in t["blocked_by"] if b not in done]
        if t["id"] in done:
            row["state"] = "done"
        elif t["id"] in live:
            row["state"] = "in-flight"
        elif t["status"] != READY_STATUS:
            row["state"] = "not-ready"
        elif not open_:
            row["state"] = "ready"
        elif len(open_) == 1 and open_[0] in live and (depth(open_[0]) is not None) and depth(open_[0]) + 1 <= MAX_STACK_DEPTH and slots.get(open_[0], MAX_STACK_SIBLINGS) > 0:
            row["state"], row["on"] = "stackable", open_[0]
            slots[open_[0]] = slots.get(open_[0], MAX_STACK_SIBLINGS) - 1
        else:
            row["state"] = "waiting"
            row["on"] = open_
        rows.append(row)
    return rows


def next_up(rows, n):
    """The first n tickets to start: ready ones first, then stackable ones, each in ticket order."""
    return [r for r in rows if r["state"] == "ready"][:n] + [r for r in rows if r["state"] == "stackable"][:max(0, n - sum(r["state"] == "ready" for r in rows))]


def branch_ids(name):
    m = re.search(r"(?:^|/|-)(ticket-\d+)(?![0-9A-Za-z])", name)
    return re.sub(r"ticket-(\d+)", lambda x: f"ticket-{int(x.group(1)):02d}", m.group(1)) if m else None


def git_facts(repo, base):
    """(merged ids, in-flight ids) from git and, when it works, gh."""
    merged, inflight = set(), set()
    has_origin = run(["git", "-C", repo, "rev-parse", "--verify", "--quiet", f"origin/{base}"])[0] == 0
    base_ref = f"origin/{base}" if has_origin else base
    _, base_tip = run(["git", "-C", repo, "rev-parse", "--verify", "--quiet", base_ref])
    _, out = run(["git", "-C", repo, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads", "refs/remotes/origin"])
    for line in out.splitlines():
        name, _, sha = line.partition(" ")
        tid = branch_ids(name)
        if not tid:
            continue
        anc = run(["git", "-C", repo, "merge-base", "--is-ancestor", sha, base_ref])[0] == 0
        if anc and sha != base_tip:
            merged.add(tid)        # merged, with commits of its own
        elif not anc:
            inflight.add(tid)
        else:
            inflight.add(tid)      # same tip as base: just created, or fast-forwarded; stays in flight (the safe side)
    rc, prs = run(["gh", "pr", "list", "--state", "all", "--limit", "200", "--json", "headRefName,state"], cwd=repo, timeout=40)
    if rc == 0 and prs:
        try:
            for p in json.loads(prs):
                tid = branch_ids(p["headRefName"])
                if not tid:
                    continue
                if p["state"] == "MERGED":
                    merged.add(tid)
                elif p["state"] == "OPEN":
                    inflight.add(tid)
        except ValueError:
            pass
    return merged, inflight - merged


def render(rows):
    w = max(len(r["id"]) for r in rows)
    lines = []
    for r in rows:
        extra = {"stackable": f" on {r['on']}", "waiting": " on " + ", ".join(r["on"] or []), "not-ready": f" ({r['status']})"}.get(r["state"], "")
        lines.append(f"{r['id'].ljust(w)}  {(r['state'] + extra).ljust(26)}  {r['title']}")
    return "\n".join(lines)


def main(argv=None):
    ap = argparse.ArgumentParser(prog="ready")
    ap.add_argument("repo")
    ap.add_argument("--map")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--next", type=int, metavar="N", help="print only the first N tickets to start")
    a = ap.parse_args(argv)
    repo = os.path.abspath(os.path.expanduser(a.repo))
    if os.path.isdir(os.path.join(repo, ".beads")) and not find_maps(repo):
        sys.exit("ready: this repo uses bd (.beads); bd support is not built yet (untested against a real .beads repo)")
    maps = find_maps(repo)
    if a.map:
        maps = [m for m in maps if os.path.basename(m) == a.map]
    if not maps:
        sys.exit("ready: no .scratch/<map>/issues/ found" + (f" for map {a.map}" if a.map else ""))
    if len(maps) > 1:
        sys.exit("ready: several maps here, pass --map: " + ", ".join(os.path.basename(m) for m in maps))
    tickets = load_tickets(maps[0])
    merged, inflight = git_facts(repo, default_branch(repo))
    rows = classify(tickets, merged, inflight)
    if a.next is not None:
        rows = next_up(rows, a.next)
    print(json.dumps(rows, indent=2) if a.json else (render(rows) if rows else "nothing to start"))


if __name__ == "__main__":
    main()
