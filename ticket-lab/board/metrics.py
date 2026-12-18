#!/usr/bin/env python3
"""Aggregate the event log into the numbers for the board's scoreboard and a metrics dashboard. Pure fold; reads nothing but events.

Usage: metrics [--range week|month|ytd|all] [--lab-since YYYY-MM-DD] [--json]
Cost is an ESTIMATE: tokens x list price (cache writes assumed 1.25x input for 5m, 2x for 1h). The org dashboard is the official spend.
"""
import argparse, json, os, statistics, sys
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events as E

CONFIG_PATH = os.path.expanduser("~/.config/ticket-lab/metrics.json")
DEFAULTS = {"hourly_usd": 180}  # used only to turn AI cost into "minutes of developer time". Your own time is measured, never priced.
LAB_SINCE = "2026-12-08"


def config():
    path = os.environ.get("TICKET_LAB_METRICS_CONFIG") or CONFIG_PATH
    try:
        with open(path) as f:
            return {**DEFAULTS, **json.load(f)}
    except (OSError, ValueError):
        return dict(DEFAULTS)


def parallel_streams(T, lo, hi):
    """Average number of tickets in flight at once, sampled at noon UTC on each day of the window that had any. Open = from first hold to merge/close."""
    spans = [(t["start_any"], t["end_any"]) for t in T.values() if t.get("start_any")]
    counts, day = [], lo.replace(hour=12, minute=0, second=0, microsecond=0)
    while day <= hi:
        n = sum(1 for a, b in spans if a <= day <= b)
        if n:
            counts.append(n)
        day += timedelta(days=1)
    return round(sum(counts) / len(counts), 1) if counts else None  # ticket-lab went live: PRs opened before this are the baseline
# $ per million tokens: input, output, cache read. Source: claude-api skill model table (cached 2026-11-03). Haiku cache read is a guess.
PRICES = {"claude-sonnet-5-5": (2, 10, 0.10), "claude-sonnet-5": (2, 10, 0.10), "claude-opus-5-5": (4, 20, 0.20), "claude-opus-5": (5, 25, 0.25),
          "claude-fable-5-2": (8, 40, 0.20), "claude-haiku-5-5": (0.10, 0.50, 0.01), "claude-opus-4-8": (5, 25, 0.25)}


def cost(detail):
    p = PRICES.get(detail.get("model"))
    if not p:
        return 0.0, detail.get("model")
    i, o, r = p
    return (detail["in"] * i + detail["out"] * o + detail["cache_read"] * r + detail["cache_write_5m"] * i * 1.25 + detail["cache_write_1h"] * i * 2) / 1e6, None


ATTEND_GAP = 600  # seconds: messages closer than this are one sitting


def attended_minutes(touch_times):
    """Minutes the human was at the keyboard: messages within 10 minutes of each other form one sitting, counted as its span plus one minute."""
    ts = sorted(touch_times)
    if not ts:
        return 0.0
    total, start, prev = 0.0, ts[0], ts[0]
    for t in ts[1:]:
        if (t - prev).total_seconds() > ATTEND_GAP:
            total += (prev - start).total_seconds() / 60 + 1
            start = t
        prev = t
    return total + (prev - start).total_seconds() / 60 + 1


def economics(with_t, cfg):
    """Cost per PR and the break-even: how many minutes of manual developer work one PR must replace for the AI route to pay. All estimates; assumptions are in cfg."""
    if not with_t:
        return None
    n = len(with_t)
    ai = sum(t["cost"] for t in with_t) / n
    attended = sum(t["attended_min"] for t in with_t)
    agent_h = sum(t["active_h"] for t in with_t)
    return {"hourly_usd": cfg["hourly_usd"], "ai_usd_per_pr": round(ai, 2), "ai_cost_as_dev_minutes": round(ai / cfg["hourly_usd"] * 60, 1),
            "attended_min_per_pr": round(attended / n, 1), "touches_per_pr": round(sum(t["touches"] for t in with_t) / n, 1),
            "agent_hours_per_your_hour": round(agent_h / (attended / 60), 1) if attended else None, "prs": n}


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
        first = iv[0][1] if iv else None
        out[tk] = {"ticket": tk, "start": start, "start_any": first, "end_any": (merged or next((E.parse_ts(e["ts"]) for e in es if e["kind"] == "closed"), None) or now) if first else None, "opened": opened, "merged": merged, "hold_h": hold,
                   "open_to_merge_d": (merged - opened).total_seconds() / 86400 if merged and opened else None,
                   "to_pr_h": (opened - start).total_seconds() / 3600 if opened and start else None,
                   "touches": sum(e["kind"] == "touch" for e in es), "attended_min": attended_minutes(E.touches(es)), "has_transcript": any(e["kind"] == "usage" for e in es),
                   "active_h": sum(e["detail"]["seconds"] for e in es if e["kind"] == "agent_active") / 3600,
                   "cost": c, "unknown_models": unknown,
                   "rounds": sum(1 for e in es if e["kind"] == "hold" and e["detail"]["who"] == "agent" and e["detail"].get("who") and e["ts"] > (opened.isoformat() if opened else "9")),
                   "bot_threads": sum(1 for e in es if e["kind"].startswith("review_") and e["detail"].get("bot")),
                   "human_reviews": sum(1 for e in es if e["kind"].startswith("review_") and not e["detail"].get("bot")),
                   "actions": {k: sum(1 for e in es if e["kind"] == k) for k in ("rebase", "ci_fix", "reply")}}
    return out


def summarize(evs, rng="week", now=None, lab_since=LAB_SINCE, cfg=None):
    cfg = cfg or config()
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
        "avg_parallel_tickets": parallel_streams(T, lo, hi),
        "human_reviews_per_pr": round(sum(t["human_reviews"] for t in opened) / len(opened), 2) if opened else None,
        "economics": economics(with_t, cfg),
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
    ap.add_argument("--report", action="store_true", help="write the weekly management report (one HTML page) and print its path")
    ap.add_argument("--snapshot", action="store_true", help="also save this result under ~/.local/share/ticket-lab/metrics/, so a past week's report stays as it was")
    a = ap.parse_args(argv)
    if a.report:
        import report
        print(report.write_report())
        return
    s = summarize(E.read_all(), a.range, lab_since=a.lab_since)
    if a.snapshot:
        d = os.path.join(os.path.dirname(E.events_dir()), "metrics")
        os.makedirs(d, exist_ok=True)
        with open(os.path.join(d, "%s-%s.json" % (a.range, datetime.now(timezone.utc).strftime("%Y-%m-%d"))), "w") as f:
            json.dump(s, f, indent=2)
    print(json.dumps(s, indent=2) if a.json else "\n".join(f"{k}: {v}" for k, v in s.items()))


if __name__ == "__main__":
    main()
