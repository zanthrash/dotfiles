"""Event log: one append-only JSONL file per ticket, in one global folder that outlives worktrees and caches.

Shape: {id, ts, ticket, repo, pr, actor, kind, detail}. ts is ISO UTC. id is a hash of source+ts+kind+ticket (+key), so a backfill rerun never double-counts.
Who holds the ticket is its own event: kind "hold", detail {"who": "agent"|"you"|"reviewers"}. intervals() folds those into the time band.
"""
import hashlib, json, os
from datetime import datetime, timezone

HOLDERS = ("agent", "you", "reviewers")


def events_dir():
    return os.environ.get("TICKET_LAB_EVENTS") or os.path.expanduser("~/.local/share/ticket-lab/events")


def parse_ts(ts):
    return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone(timezone.utc)


def make(ticket, kind, ts, actor="agent", repo=None, pr=None, detail=None, source="board", key=""):
    """key tells two same-kind events at the same second apart (e.g. two reviewers)."""
    eid = hashlib.sha1(f"{source}|{ts}|{kind}|{ticket}|{key}".encode()).hexdigest()[:16]
    return {"id": eid, "ts": ts, "ticket": ticket, "repo": repo, "pr": pr, "actor": actor, "kind": kind, "detail": detail or {}}


def _path(ticket):
    safe = "".join(c for c in ticket if c.isalnum() or c in "-_.") or "unknown"
    return os.path.join(events_dir(), safe + ".jsonl")


def read(ticket):
    try:
        with open(_path(ticket)) as f:
            out = []
            for line in f:
                try:
                    out.append(json.loads(line))
                except ValueError:
                    pass  # a torn last line from a crash is skipped, not fatal
            return sorted(out, key=lambda e: e["ts"])
    except OSError:
        return []


def read_all():
    d = events_dir()
    try:
        names = sorted(n for n in os.listdir(d) if n.endswith(".jsonl"))
    except OSError:
        return []
    return [e for n in names for e in read(n[:-6])]


def append(ev):
    """Append unless this id is already logged. True when written. O_APPEND keeps concurrent writers' lines whole."""
    if ev["kind"] == "hold" and ev["detail"].get("who") not in HOLDERS:
        raise ValueError("hold needs detail.who in " + str(HOLDERS))
    if any(e["id"] == ev["id"] for e in read(ev["ticket"])):
        return False
    os.makedirs(events_dir(), exist_ok=True)
    fd = os.open(_path(ev["ticket"]), os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
    try:
        os.write(fd, (json.dumps(ev, separators=(",", ":")) + "\n").encode())
    finally:
        os.close(fd)
    return True


def intervals(events, now):
    """[(who, start, end)] from consecutive hold events; the last runs to `now` (a datetime). Repeats of the same holder merge."""
    holds = [(parse_ts(e["ts"]), e["detail"]["who"]) for e in sorted(events, key=lambda e: e["ts"]) if e["kind"] == "hold"]
    ends = [parse_ts(e["ts"]) for e in events if e["kind"] in ("merged", "closed")]
    stop = min(ends) if ends else now  # a merged or closed ticket holds nothing after that
    out = []
    for i, (t, who) in enumerate(holds):
        end = min(holds[i + 1][0], stop) if i + 1 < len(holds) else stop
        if end <= t:
            continue
        if out and out[-1][0] == who and out[-1][2] == t:
            out[-1] = (who, out[-1][1], end)
        else:
            out.append((who, t, end))
    return out


def touches(events):
    """Times a human stepped in: events by actor 'you' of kind 'touch'."""
    return [parse_ts(e["ts"]) for e in events if e["actor"] == "you" and e["kind"] == "touch"]
