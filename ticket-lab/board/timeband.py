#!/usr/bin/env python3
"""Per-ticket "where the time went" for the board's bottom band, from the event log.

Usage: timeband [--days N] [--json]     -> {"now": ms, "days": N, "tickets": {KEY: {"segments": [[who, startMs, endMs]], "touches": [ms], "done": bool}}}
Only tickets with a segment inside the window. Segments are clipped to the window. Stale (abandoned, silent 14+ days, never merged) tickets are left out.
"""
import argparse, json, os, sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events as E

STALE_DAYS = 14


def ms(dt):
    return int(dt.timestamp() * 1000)


def bands(evs, now, days=14):
    lo = now - timedelta(days=days)
    by = {}
    for e in evs:
        by.setdefault(e["ticket"], []).append(e)
    out = {}
    for tk, es in by.items():
        es.sort(key=lambda e: e["ts"])
        done = any(e["kind"] in ("merged", "closed") for e in es)
        if not done and (now - E.parse_ts(es[-1]["ts"])).days > STALE_DAYS:
            continue
        segs = [[w, ms(max(a, lo)), ms(min(b, now))] for w, a, b in E.intervals(es, now) if min(b, now) > max(a, lo)]
        if not segs:
            continue
        out[tk] = {"segments": segs, "touches": [ms(t) for t in E.touches(es) if lo <= t <= now], "done": done}
    return out


def radar(evs, now, days=30, min_reviews=2):
    """Per human reviewer: how many reviews and the median hours from the PR going to reviewers to their review. Only people with min_reviews or more: one slow review is not a pattern."""
    import statistics
    lo = now - timedelta(days=days)
    waits, by = {}, {}
    for e in evs:
        by.setdefault(e["ticket"], []).append(e)
    for es in by.values():
        last = None
        for e in sorted(es, key=lambda e: e["ts"]):
            if e["kind"] == "hold" and e["detail"]["who"] == "reviewers":
                last = E.parse_ts(e["ts"])
            elif e["kind"].startswith("review_") and not e["detail"].get("bot") and last and E.parse_ts(e["ts"]) >= lo:
                waits.setdefault(e["detail"]["by"], []).append((E.parse_ts(e["ts"]) - last).total_seconds() / 3600)
    out = [{"who": w, "reviews": len(v), "median_h": round(statistics.median(v), 1)} for w, v in waits.items() if len(v) >= min_reviews]
    return sorted(out, key=lambda r: r["median_h"])


def baseline_review_hours(evs, now, days=60):
    """Usual time a merged PR spent with reviewers (median hours), for the stuck clock. None when there is no history."""
    import statistics
    lo, by, xs = now - timedelta(days=days), {}, []
    for e in evs:
        by.setdefault(e["ticket"], []).append(e)
    for es in by.values():
        m = next((E.parse_ts(e["ts"]) for e in es if e["kind"] == "merged"), None)
        if m and m >= lo:
            xs.append(sum((b - a).total_seconds() / 3600 for w, a, b in E.intervals(es, now) if w == "reviewers"))
    return round(statistics.median(xs), 1) if xs else None


def main(argv=None):
    ap = argparse.ArgumentParser(prog="timeband")
    ap.add_argument("--days", type=int, default=14)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    now = datetime.now(timezone.utc)
    evs = E.read_all()
    print(json.dumps({"now": ms(now), "days": a.days, "tickets": bands(evs, now, a.days), "radar": radar(evs, now), "usual_review_h": baseline_review_hours(evs, now)}))


if __name__ == "__main__":
    main()
