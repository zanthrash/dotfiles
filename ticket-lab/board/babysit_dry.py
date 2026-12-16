#!/usr/bin/env python3
"""babysit_dry: READ-ONLY prototype. For each open PR with a worktree, print what the babysitter WOULD do. Changes nothing.
Usage: babysit_dry.py [--roots DIR,...] [--now ISO]   (now only for tests/replays)
"""
import argparse, json, os, re, subprocess, sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import board  # noqa: E402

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
            acts.append(("draft nudge + who else could review", "waited %.1f working days" % waited))
        elif waited >= 1:
            acts.append(("draft nudge", "waited %.1f working days" % waited))
    return acts or [("nothing", "all quiet")]


EXTRA = ("timelineItems(last:20,itemTypes:[REVIEW_REQUESTED_EVENT,READY_FOR_REVIEW_EVENT,HEAD_REF_FORCE_PUSHED_EVENT,PULL_REQUEST_COMMIT]){nodes{__typename "
         "... on ReviewRequestedEvent{createdAt} ... on ReadyForReviewEvent{createdAt} ... on HeadRefForcePushedEvent{createdAt} ... on PullRequestCommit{commit{committedDate}}}} "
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
        node = json.loads(out)["data"]["repository"]
    except (ValueError, KeyError, TypeError):
        return res
    for p in prs:
        n = node.get("p%d" % p["number"]) or {}
        cm = ((n.get("commits") or {}).get("nodes") or [{}])[0] or {}
        ctx = (((cm.get("commit") or {}).get("statusCheckRollup") or {}).get("contexts") or {}).get("nodes") or []
        failing = [c.get("name") or c.get("context") for c in ctx if (c.get("conclusion") or c.get("state")) in BAD]
        res[p["number"]] = {"since": since_of((n.get("timelineItems") or {}).get("nodes") or []), "failing": failing}
    return res


def lane_of(path):
    r = subprocess.run([os.path.join(os.path.dirname(board.__file__), "..", "bin", "lane"), path], capture_output=True, text=True)
    return (r.stdout.split() or ["C"])[0]  # unknown -> strictest


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--roots", default=os.environ.get("BOARD_ROOTS", "~/work,~/play,~/spike"))
    ap.add_argument("--now")
    a = ap.parse_args(argv)
    now = datetime.fromisoformat(a.now.replace("Z", "+00:00")) if a.now else datetime.now(timezone.utc)
    rows = [r for r in board.collect(a.roots.split(",")) if r["pr"] and r["pr"]["state"] == "OPEN"]
    by_repo = {}
    for r in rows:
        by_repo.setdefault(r["repo_path"], []).append(r["pr"])
    ex = {rp: extras(rp, prs) for rp, prs in by_repo.items()}
    print("DRY RUN: nothing below was done.\n")
    story = []
    for r in rows:
        p = {"mergeable": None, "mergeState": None, "threads": {"human": 0, "bot": 0}, **r["pr"], **ex.get(r["repo_path"], {}).get(r["pr"]["number"], {})}
        lane = lane_of(r["path"])
        since = p.get("since")
        waited = working_days(datetime.fromisoformat(since.replace("Z", "+00:00")), now) if since else None
        acts = decide(p, lane, waited)
        print("#%s %s  lane %s  CI %s  review %s" % (p["number"], r["jira"] or r["branch"], lane, p["checks"].lower(), p["review"].lower() or "none"))
        for act, why in acts:
            print("   would: %s  (%s)" % (act, why))
        story.append((p["number"], r["jira"] or r["branch"], acts))
    print("\n--- morning story (mock) ---")
    for n, k, acts in story:
        quiet = acts == [("nothing", "all quiet")]
        print("%s #%s: %s" % (k, n, "all quiet overnight" if quiet else "; ".join(x for x, _ in acts)))


if __name__ == "__main__":
    main()
