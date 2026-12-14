#!/usr/bin/env python3
"""Aggregate the event log into the numbers for the board's scoreboard and a metrics dashboard. Pure fold; reads nothing but events.

Usage: metrics [--range week|month|ytd|all] [--lab-since YYYY-MM-DD] [--json]
Cost is an ESTIMATE: tokens x list price (cache writes assumed 1.25x input for 5m, 2x for 1h). The org dashboard is the official spend.
"""
import argparse, json, os, statistics, sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events as E

LAB_SINCE = "2026-12-08"  # ticket-lab went live: PRs opened before this are the baseline
# $ per million tokens: input, output, cache read. Source: claude-api skill model table (cached 2026-11-03). Haiku cache read is a guess.
PRICES = {"claude-sonnet-5-5": (2, 10, 0.10), "claude-sonnet-5": (2, 10, 0.10), "claude-opus-5-5": (4, 20, 0.20), "claude-opus-5": (5, 25, 0.25),
          "claude-fable-5-2": (8, 40, 0.20), "claude-haiku-5-5": (0.10, 0.50, 0.01), "claude-opus-4-8": (5, 25, 0.25)}


def cost(detail):
    p = PRICES.get(detail.get("model"))
    if not p:
        return 0.0, detail.get("model")
    i, o, r = p
    return (detail["in"] * i + detail["out"] * o + detail["cache_read"] * r + detail["cache_write_5m"] * i * 1.25 + detail["cache_write_1h"] * i * 2) / 1e6, None


def window(rng, now):
    if rng == "week":
        return now - timedelta(days=7), now
    if rng == "month":
        return now - timedelta(days=30), now
    if rng == "ytd":
        return datetime(now.year, 1, 1, tzinfo=timezone.utc), now
    return datetime(2000, 1, 1, tzinfo=timezone.utc), now


def med(xs):
    return round(statistics.median(xs), 2) if xs else None


STALE_DAYS = 14


def per_ticket(evs, now, lo, hi):
    """One record per ticket from its events."""
    by = {}
    for e in evs:
        by.setdefault(e["ticket"], []).append(e)
    out = {}
    for tk, es in by.items():
        es.sort(key=lambda e: e["ts"])
        iv = E.intervals(es, now)
        done = any(e["kind"] in ("merged", "closed") for e in es)
        stale = not done and (now - E.parse_ts(es[-1]["ts"])).days > STALE_DAYS  # abandoned: its clock is not a measure of anything
        hold = {"agent": 0.0, "you": 0.0, "reviewers": 0.0}
        for who, a, b in ([] if stale else iv):
            a, b = max(a, lo), min(b, hi)  # only the time inside the window
            if b > a:
                hold[who] += (b - a).total_seconds() / 3600
        opened = next((E.parse_ts(e["ts"]) for e in es if e["kind"] == "pr_opened"), None)
        merged = next((E.parse_ts(e["ts"]) for e in es if e["kind"] == "merged"), None)
        # Work start is only knowable from a transcript: GitHub commit dates can't tell when typing began.
        t_first = min((e["ts"] for e in es if e["kind"] in ("usage", "touch", "agent_active")), default=None)
        start = E.parse_ts(t_first) if t_first else None
        c, unknown = 0.0, set()
        for e in es:
            if e["kind"] == "usage":
                v, u = cost(e["detail"])
                c += v
                if u:
                    unknown.add(u)
        out[tk] = {"ticket": tk, "start": start, "opened": opened, "merged": merged, "hold_h": hold,
                   "open_to_merge_d": (merged - opened).total_seconds() / 86400 if merged and opened else None,
                   "to_pr_h": (opened - start).total_seconds() / 3600 if opened and start else None,
                   "touches": sum(e["kind"] == "touch" for e in es), "has_transcript": any(e["kind"] == "usage" for e in es),
                   "active_h": sum(e["detail"]["seconds"] for e in es if e["kind"] == "agent_active") / 3600,
                   "cost": c, "unknown_models": unknown,
                   "rounds": sum(1 for e in es if e["kind"] == "hold" and e["detail"]["who"] == "agent" and e["detail"].get("who") and e["ts"] > (opened.isoformat() if opened else "9")),
                   "bot_threads": sum(1 for e in es if e["kind"].startswith("review_") and e["detail"].get("bot")),
                   "human_reviews": sum(1 for e in es if e["kind"].startswith("review_") and not e["detail"].get("bot")),
                   "actions": {k: sum(1 for e in es if e["kind"] == k) for k in ("rebase", "ci_fix", "reply")}}
    return out


def summarize(evs, rng="week", now=None, lab_since=LAB_SINCE):
    now = now or datetime.now(timezone.utc)
    lo, hi = window(rng, now)
    T = per_ticket(evs, now, lo, hi)
    inr = lambda t: t and lo <= t <= hi
    opened = [t for t in T.values() if inr(t["opened"])]
    merged = [t for t in T.values() if inr(t["merged"])]
    lab = E.parse_ts(lab_since + "T00:00:00Z")
    held = {k: sum(t["hold_h"][k] for t in T.values()) for k in ("agent", "you", "reviewers")}  # all tickets' time inside the window
    tot = sum(held.values()) or 1
    with_t = [t for t in opened if t["has_transcript"]]
    after = [t for t in opened if t["opened"] >= lab]
    before = [t for t in opened if t["opened"] < lab]
    return {
        "range": rng, "from": lo.isoformat(), "to": hi.isoformat(), "estimated": True,
        "prs_opened": len(opened), "prs_merged": len(merged),
        "median_hours_to_pr": med([t["to_pr_h"] for t in opened if t["to_pr_h"] is not None]),
        "median_days_open_to_merge": med([t["open_to_merge_d"] for t in merged if t["open_to_merge_d"] is not None]),
        "median_hours_in_review": med([t["hold_h"]["reviewers"] for t in opened]),
        "review_rounds_per_pr": round(sum(t["rounds"] for t in opened) / len(opened), 2) if opened else None,
        "share": {k: round(v / tot, 3) for k, v in held.items()},
        "hours": {k: round(v, 1) for k, v in held.items()},
        "touches_per_pr": round(sum(t["touches"] for t in with_t) / len(with_t), 2) if with_t else None,
        "agent_active_hours": round(sum(t["active_h"] for t in with_t), 1),
        "cost_usd_est": round(sum(t["cost"] for t in with_t), 2),
        "cost_per_pr_usd_est": round(sum(t["cost"] for t in with_t) / len(with_t), 2) if with_t else None,
        "prs_with_transcripts": len(with_t),
        "babysit_actions": {k: sum(t["actions"][k] for t in opened) for k in ("rebase", "ci_fix", "reply")},
        "bot_review_comments": sum(t["bot_threads"] for t in opened), "human_reviews": sum(t["human_reviews"] for t in opened),
        "before_after": {"lab_since": lab_since, "before": {"prs": len(before), "median_days_open_to_merge": med([t["open_to_merge_d"] for t in before if t["open_to_merge_d"] is not None])},
                         "after": {"prs": len(after), "median_days_open_to_merge": med([t["open_to_merge_d"] for t in after if t["open_to_merge_d"] is not None]), "median_hours_to_pr": med([t["to_pr_h"] for t in after if t["to_pr_h"] is not None])}},
        "unknown_models": sorted({m for t in opened for m in t["unknown_models"]}),
    }


def main(argv=None):
    ap = argparse.ArgumentParser(prog="metrics")
    ap.add_argument("--range", default="week", choices=["week", "month", "ytd", "all"])
    ap.add_argument("--lab-since", default=LAB_SINCE)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    s = summarize(E.read_all(), a.range, lab_since=a.lab_since)
    print(json.dumps(s, indent=2) if a.json else "\n".join(f"{k}: {v}" for k, v in s.items()))


if __name__ == "__main__":
    main()
