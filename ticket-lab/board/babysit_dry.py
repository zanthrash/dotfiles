#!/usr/bin/env python3
"""babysit_dry: READ-ONLY prototype. For each open PR with a worktree, print what the babysitter WOULD do. Changes nothing.
Usage: babysit_dry.py [--roots DIR,...] [--now ISO]   (now only for tests/replays)
"""
import argparse, json, os, re, subprocess, sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import board  # noqa: E402
import events as E  # noqa: E402
import timeband  # noqa: E402
import drafts as DR  # noqa: E402

BAD = ("FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE")
# ponytail: counts weekdays only; holidays are not skipped
def working_days(start, end):
    n, d = 0.0, start
    while d < end:
        nxt = min(end, (d.replace(hour=0, minute=0, second=0, microsecond=0) + __import__("datetime").timedelta(days=1)))
        if d.weekday() < 5:
            n += (nxt - d).total_seconds() / 86400
        d = nxt
    return n


def owners_of(path, rules):
    """Last matching CODEOWNERS rule wins. rules = [(prefix, [logins])]. ponytail: directory prefixes and exact paths only, no globs (this repo has none)."""
    hit = []
    for pre, who in rules:
        if path == pre.strip("/") or (pre.endswith("/") and path.startswith(pre.lstrip("/"))):
            hit = who
    return hit


def parse_codeowners(text):
    rules = []
    for ln in text.splitlines():
        parts = ln.split()
        if parts and not parts[0].startswith("#"):
            rules.append((parts[0], [w.lstrip("@").lower() for w in parts[1:]]))
    return rules


def suggest(files, rules, author, reviewed, n=3):
    """Top n owners by how many changed files they own, minus the author and anyone who already reviewed. -> [(login, owned, total)]"""
    skip = {(author or "").lower(), *(r.lower() for r in reviewed)}
    count, rank = {}, {}
    for fl in files:
        for i, w in enumerate(owners_of(fl, rules)):
            if w not in skip:
                count[w] = count.get(w, 0) + 1
                rank[w] = min(rank.get(w, i), i)  # earlier in the list = more commits
    top = sorted(count, key=lambda w: (-count[w], rank[w], w))[:n]
    return [(w, count[w], len(files)) for w in top]


def short(login):
    return re.sub(r"_rba$", "", str(login or ""))


def try_instead(requested, radar, limit=2):
    """Fastest reviewers not yet asked (median answer within ~4h). Same rule as the board's "try" line. -> [(name, hours)]"""
    asked = {short(x) for x in requested or []}
    return [(short(r["who"]), r["median_h"]) for r in radar if short(r["who"]) not in asked and r["median_h"] <= 4][:limit]


def total_wait_h(entry, now_ms):
    """Hours with reviewers right now, since they were first asked (the board's number). None if the PR isn't with reviewers."""
    segs = sorted((entry or {}).get("segments") or [], key=lambda s: s[1])
    return (now_ms - segs[-1][1]) / 3600e3 if segs and segs[-1][0] == "reviewers" and now_ms - segs[-1][2] <= 5 * 60e3 else None


def fmt_h(h):
    return "%dd %dh" % divmod(int(h), 24) if h >= 24 else "%dh" % h


def decide(p, lane, waited):
    """Pure. p = PR dict (board fields + failing list); lane A/B/C; waited = working days since review was asked. -> [(action, why)]"""
    if p["state"] != "OPEN":
        return [("stop", "merged or closed")]
    acts = []
    if p["mergeable"] == "CONFLICTING":
        acts.append(("rebase", "real conflict; --force-with-lease on own branch" + ("; lane C: report only" if lane == "C" else "")))
    elif p["mergeState"] == "BEHIND":
        acts.append(("none", "BEHIND only: a force-push would restart CI and reviews"))
    if p["checks"] == "FAILING":
        names = ", ".join(p.get("failing") or ["(unknown job)"])
        acts.append(("read CI failure", names + "; classify flake/real/unknown; rerun is OFF"))
    h, b = p["threads"]["human"], p["threads"]["bot"]
    if p.get("drafted"):
        acts.append(("%d DRAFT repl%s waiting for you" % (p["drafted"], "y" if p["drafted"] == 1 else "ies"), "read, edit, post it yourself (y copies)"))
    if h:
        acts.append(("classify %d human thread(s)" % h, "true miss -> " + ("draft only (lane C)" if lane == "C" else "prove, then fix") + "; rest -> DRAFT reply for you"))
    if b:
        acts.append(("check %d bot thread(s)" % b, "inherited smell -> one PR comment; else fix"))
    if p["isDraft"] and p["checks"] == "PASSING" and lane == "A":
        acts.append(("mark ready", "lane A, CI green"))
    if p["review"] == "APPROVED" and p["checks"] == "PASSING" and p["mergeable"] == "MERGEABLE":
        acts.append(("PING: ready for you to merge", "approved, green, no conflict"))
    elif not p["isDraft"] and p["review"] != "APPROVED" and p["checks"] == "PASSING" and waited is not None:
        if waited >= 3:
            acts.append(("PING: reviewer stuck %.1f working days" % waited, "pick another reviewer or ask in channel"))
        elif waited >= 2:
            asked_set = {short(x) for x in p.get("requested", [])}
            fmt = lambda xs: ", ".join("%s (owns %d/%d files)" % (short(w), k, t) for w, k, t in xs) or "none"
            owners_asked = [x for x in p.get("suggest") or [] if short(x[0]) in asked_set]
            owners_new = [x for x in p.get("suggest") or [] if short(x[0]) not in asked_set]
            fast = ", ".join("%s %s" % (w, fmt_h(h)) for w, h in p.get("try") or []) or "none"
            total = fmt_h(p["total_h"]) + " in all" if p.get("total_h") is not None else "total unknown"
            acts.append(("draft nudge + who else could review", "waited %.1f working days since last push, %s; nudge owners already asked: %s; ask owners next: %s; fastest to try: %s"
                         % (waited, total, fmt(owners_asked), fmt(owners_new), fast)))
        elif waited >= 1:
            acts.append(("draft nudge", "waited %.1f working days" % waited))
    return acts or [("nothing", "all quiet")]


EXTRA = ("timelineItems(last:20,itemTypes:[REVIEW_REQUESTED_EVENT,READY_FOR_REVIEW_EVENT,HEAD_REF_FORCE_PUSHED_EVENT,PULL_REQUEST_COMMIT]){nodes{__typename "
         "... on ReviewRequestedEvent{createdAt} ... on ReadyForReviewEvent{createdAt} ... on HeadRefForcePushedEvent{createdAt} ... on PullRequestCommit{commit{committedDate}}}} "
         "author{login} files(first:100){nodes{path}} reviews(first:50){nodes{author{login}}} "
         "commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{__typename "
         "... on CheckRun{name conclusion} ... on StatusContext{context state}}}}}}}")


def since_of(nodes):
    """When the reviewers' wait started: the latest review request, ready, push or new commit. A push can reset a review in flight."""
    ts = [x.get("createdAt") or (x.get("commit") or {}).get("committedDate") for x in nodes]
    ts = [x for x in ts if x]
    return max(ts) if ts else None  # ponytail: a commit dated before the request can't win; ISO strings sort


def extras(repo, prs):
    """{number: {since, failing}} in one read-only GraphQL call."""
    m = re.match(r"https://github\.com/([^/]+)/([^/]+)/pull/", prs[0]["url"])
    q = "query{repository(owner:%s,name:%s){%s}}" % (json.dumps(m.group(1)), json.dumps(m.group(2)),
        " ".join("p%d:pullRequest(number:%d){%s}" % (p["number"], p["number"], EXTRA) for p in prs))
    rc, out = board.run(["gh", "api", "graphql", "-f", "query=" + q], cwd=repo, timeout=60)
    res = {}
    try:
        with open(os.path.join(repo, ".github", "CODEOWNERS")) as fh:
            rules = parse_codeowners(fh.read())
    except OSError:
        rules = []
    try:
        node = json.loads(out)["data"]["repository"]
    except (ValueError, KeyError, TypeError):
        return res
    for p in prs:
        n = node.get("p%d" % p["number"]) or {}
        cm = ((n.get("commits") or {}).get("nodes") or [{}])[0] or {}
        ctx = (((cm.get("commit") or {}).get("statusCheckRollup") or {}).get("contexts") or {}).get("nodes") or []
        failing = [c.get("name") or c.get("context") for c in ctx if (c.get("conclusion") or c.get("state")) in BAD]
        files = [x["path"] for x in (n.get("files") or {}).get("nodes") or []]
        reviewed = {((x or {}).get("author") or {}).get("login") or "" for x in (n.get("reviews") or {}).get("nodes") or []}
        res[p["number"]] = {"since": since_of((n.get("timelineItems") or {}).get("nodes") or []), "failing": failing,
                            "suggest": suggest(files, rules, (n.get("author") or {}).get("login"), reviewed - {""})}
    return res


def lane_of(path):
    r = subprocess.run([os.path.join(os.path.dirname(board.__file__), "..", "bin", "lane"), path], capture_output=True, text=True)
    return (r.stdout.split() or ["C"])[0]  # unknown -> strictest


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--roots", default=os.environ.get("BOARD_ROOTS", "~/work,~/play,~/spike"))
    ap.add_argument("--now")
    ap.add_argument("--save", action="store_true", help="write the morning-story snapshot the board reads")
    a = ap.parse_args(argv)
    now = datetime.fromisoformat(a.now.replace("Z", "+00:00")) if a.now else datetime.now(timezone.utc)
    rows = [r for r in board.collect(a.roots.split(",")) if r["pr"] and r["pr"]["state"] == "OPEN"]
    by_repo = {}
    for r in rows:
        by_repo.setdefault(r["repo_path"], []).append(r["pr"])
    ex = {rp: extras(rp, prs) for rp, prs in by_repo.items()}
    evs = E.read_all()
    viewer = subprocess.run(["gh", "api", "user", "--jq", ".login"], capture_output=True, text=True).stdout.strip()
    band = timeband.bands(evs, now, 14)
    radar = timeband.radar(evs, now)
    print("DRY RUN: nothing below was done.\n")
    story, snap = [], []
    for r in rows:
        p = {"mergeable": None, "mergeState": None, "threads": {"human": 0, "bot": 0}, **r["pr"], **ex.get(r["repo_path"], {}).get(r["pr"]["number"], {})}
        lane = lane_of(r["path"])
        p["total_h"] = total_wait_h(band.get(r["jira"] or ""), int(now.timestamp() * 1000))
        p["try"] = try_instead(p.get("requested"), radar)
        waiting = []
        if p["threads"]["human"]:  # the board's "human" count includes agent reviews posted under a person's login
            pk = DR.fetch_threads(r["repo_path"], p["number"], viewer)
            waiting = DR.refresh(p["number"], pk)
            have = {d["thread"] for d in DR.load_drafts(p["number"])}
            p["threads"] = {**p["threads"], "human": len([x for x in pk if not x["answered"] and x["kind"] != "bot" and x["id"] not in have])}
        p["drafted"] = len(waiting)
        since = p.get("since")
        waited = working_days(datetime.fromisoformat(since.replace("Z", "+00:00")), now) if since else None
        acts = decide(p, lane, waited)
        print("#%s %s  lane %s  CI %s  review %s" % (p["number"], r["jira"] or r["branch"], lane, p["checks"].lower(), p["review"].lower() or "none"))
        for act, why in acts:
            print("   would: %s  (%s)" % (act, why))
        story.append((p["number"], r["jira"] or r["branch"], acts))
        snap.append(snapshot_item(p, r["jira"] or r["branch"], lane, acts, waiting))
    print("\n--- morning story (mock) ---")
    for n, k, acts in story:
        quiet = acts == [("nothing", "all quiet")]
        print("%s #%s: %s" % (k, n, "all quiet overnight" if quiet else "; ".join(x for x, _ in acts)))

    if a.save:
        d = os.environ.get("TICKET_LAB_BABYSIT") or os.path.expanduser("~/.local/share/ticket-lab/babysit")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "story.json"), "w") as fh:  # ponytail: latest snapshot only, overwritten; keep history once real actions run
            json.dump({"at": now.strftime("%Y-%m-%dT%H:%M:%SZ"), "dry": True, "prs": snap}, fh, indent=1)
        print("\nsaved story.json")


def snapshot_item(p, key, lane, acts, drafts=()):
    """One PR's story entry for the board. ping = needs you (the board turns it red)."""
    quiet = acts == [("nothing", "all quiet")]
    return {"id": key, "number": p["number"], "url": p.get("url"), "lane": lane, "quiet": quiet,
            "drafts": [{k: d.get(k) for k in ("path", "line", "class", "severity", "by", "reason", "reply")} for d in drafts],
            "acts": [{"act": x, "why": y, "ping": x.startswith("PING")} for x, y in acts if not quiet]}


if __name__ == "__main__":
    main()
