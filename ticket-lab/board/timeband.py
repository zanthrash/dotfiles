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


def main(argv=None):
    ap = argparse.ArgumentParser(prog="timeband")
    ap.add_argument("--days", type=int, default=14)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    now = datetime.now(timezone.utc)
    print(json.dumps({"now": ms(now), "days": a.days, "tickets": bands(E.read_all(), now, a.days)}))


if __name__ == "__main__":
    main()
