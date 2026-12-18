#!/usr/bin/env python3
"""Backfill the event log from GitHub history of your own PRs, so stats start with real history, not zeros.

Usage: backfill [--repo DIR] [--limit N]    (reruns are safe: event ids are stable)
Who-holds-it is inferred from GitHub only, so it is an estimate:
  first commit -> PR opened: agent.  PR opened: reviewers.  A review with feedback: agent (addressing it).
  A push after feedback: reviewers.  Approved: you (yours to merge).  Merged/closed: ends the clock.
Whether an agent or a human did the typing is NOT knowable from GitHub; transcripts (backfill_cost) add touches later.
"""
import argparse, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events as E

BOT_HINTS = ("bot", "unblocked", "copilot", "qlty", "snyk", "sonar")


def is_bot(login):
    return any(h in (login or "").lower() for h in BOT_HINTS)


KEY_RE = re.compile(r"[A-Z][A-Z0-9]+-\d+")
FIELDS = "number,title,headRefName,createdAt,mergedAt,closedAt,state,isDraft,reviews,commits,comments,additions,deletions,changedFiles,author"


def ticket_of(pr):
    m = KEY_RE.search(pr.get("headRefName") or "") or KEY_RE.search(pr.get("title") or "")
    return m.group(0) if m else None


def fresh(pr, days, now=None):
    """True when days is 0 (no filter) or the PR was updated within the last `days` days."""
    if not days:
        return True
    from datetime import datetime, timedelta, timezone
    return E.parse_ts(pr["updatedAt"]) >= (now or datetime.now(timezone.utc)) - timedelta(days=days)


def events_from_pr(pr, repo, me):
    """Pure: one gh PR json -> list of events. Reviews/comments by anyone but `me` are reviewers' actions."""
    tk = ticket_of(pr)
    if not tk:
        return []
    n = pr["number"]
    ev = lambda kind, ts, actor="agent", detail=None, key="": E.make(tk, kind, ts, actor, repo, n, detail, "backfill", key)
    out = []
    # authoredDate: when the work was typed. committedDate moves on every rebase.
    commits = sorted((c.get("authoredDate") or c.get("committedDate")) for c in pr.get("commits", []) if c.get("authoredDate") or c.get("committedDate"))
    first = commits[0] if commits else pr["createdAt"]
    if first > pr["createdAt"]:
        first = pr["createdAt"]
    out.append(ev("hold", first, "agent", {"who": "agent"}, "start"))
    out.append(ev("pr_opened", pr["createdAt"], "agent", {"title": pr.get("title", "")[:120], "files": pr.get("changedFiles"), "additions": pr.get("additions"), "deletions": pr.get("deletions")}))
    out.append(ev("hold", pr["createdAt"], "reviewers", {"who": "reviewers"}, "opened"))
    feedback = []  # (ts, kind, who)
    for r in pr.get("reviews", []):
        who = (r.get("author") or {}).get("login", "")
        ts = r.get("submittedAt")
        if not ts or who == me:
            continue
        st = r.get("state")
        out.append(ev("review_" + st.lower(), ts, "reviewer", {"by": who, "bot": is_bot(who)}, who + st))
        if st in ("CHANGES_REQUESTED", "COMMENTED"):
            feedback.append((ts, "feedback"))
        elif st == "APPROVED":
            feedback.append((ts, "approved"))
    for c in pr.get("comments", []):
        who = (c.get("author") or {}).get("login", "")
        if c.get("createdAt") and who != me and not is_bot(who):
            feedback.append((c["createdAt"], "feedback"))
    pushes = [c for c in commits if c > pr["createdAt"]]
    seq = sorted(feedback + [(c, "push") for c in pushes])
    holder = "reviewers"
    for i, (ts, k) in enumerate(seq):
        if k == "feedback" and not (i + 1 < len(seq) and seq[i + 1][1] == "push"):
            continue  # a comment nobody pushed a change for was not work for the agent
        want = {"feedback": "agent", "push": "reviewers" if holder == "agent" else holder, "approved": "you"}[k]
        if k == "push" and holder == "you":
            want = "reviewers"  # new code after an approval needs another look
        if want != holder:
            out.append(ev("hold", ts, "agent", {"who": want}, k))
            holder = want
    end = pr.get("mergedAt") or (pr.get("closedAt") if pr.get("state") == "CLOSED" else None)
    if end:
        out.append(ev("merged" if pr.get("mergedAt") else "closed", end, "you" if pr.get("mergedAt") else "agent"))
    return out


def gh(args, cwd):
    r = subprocess.run(["gh"] + args, cwd=cwd, capture_output=True, text=True, timeout=120)
    return json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else None


def main(argv=None):
    ap = argparse.ArgumentParser(prog="backfill")
    ap.add_argument("--repo", default=os.path.expanduser("~/work/experience-marketplace"))
    ap.add_argument("--limit", type=int, default=300)
    ap.add_argument("--recent", type=int, default=0, metavar="DAYS", help="only PRs updated in the last DAYS days (fast; for the board's background refresh)")
    ap.add_argument("--transcripts", action="store_true", help="instead of GitHub: touches, agent time and tokens from ~/.claude/projects")
    a = ap.parse_args(argv)
    if a.transcripts:
        import transcripts
        print("%d worktrees, %d events, %d new" % transcripts.backfill())
        return
    me = subprocess.run(["gh", "api", "user", "--jq", ".login"], capture_output=True, text=True).stdout.strip()
    lst = gh(["pr", "list", "--author", "@me", "--state", "all", "--limit", str(a.limit), "--json", "number,headRefName,title,updatedAt"], a.repo) or []
    nums = [p["number"] for p in lst if ticket_of(p) and fresh(p, a.recent)]
    with ThreadPoolExecutor(max_workers=6) as ex:
        prs = list(ex.map(lambda n: gh(["pr", "view", str(n), "--json", FIELDS], a.repo), nums))
    repo = os.path.basename(a.repo)
    added = total = 0
    for pr in prs:
        for e in events_from_pr(pr or {}, repo, me) if pr else []:
            total += 1
            added += E.append(e)
    print(f"{len(nums)} PRs, {total} events, {added} new")


if __name__ == "__main__":
    main()
