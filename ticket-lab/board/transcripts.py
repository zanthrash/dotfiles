"""Backfill from Claude transcripts (~/.claude/projects/<worktree>/**/*.jsonl): human touches, agent active time, token usage.

Per worktree folder -> ticket key from the folder name. Subagent files (validator, reviewer) are in the same folder tree, so their tokens count.
Events: touch (actor you, one per human message), agent_active (seconds per session-hour), usage (tokens per session-model-hour). Cost is computed later from tokens (an estimate).
"""
import json, os, re, sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events as E

KEY_RE = re.compile(r"[A-Z][A-Z0-9]+-\d+")
GAP = 300  # seconds: a longer silence is not the agent working


def ticket_of_dir(name):
    m = KEY_RE.search(name)
    return m.group(0) if m else None


def is_human(line):
    """A message the person typed or a slash command they ran. Tool results, subagent prompts and injected context are not."""
    if line.get("type") != "user" or line.get("isSidechain") or line.get("isMeta"):
        return False
    c = (line.get("message") or {}).get("content")
    if isinstance(c, list):
        if any(b.get("type") == "tool_result" for b in c if isinstance(b, dict)):
            return False
        c = " ".join(b.get("text", "") for b in c if isinstance(b, dict) and b.get("type") == "text")
    c = (c or "").strip()
    return bool(c) and not c.startswith(("<system-reminder", "<local-command", "Caveat:"))


def hour(ts):
    return ts[:13] + ":00:00Z"


def events_from_lines(lines, ticket, repo):
    """Pure: parsed transcript lines (any mix of sessions) -> events."""
    out, seen, usage, stamps = [], {}, {}, {}
    for ln in lines:
        ts, sid = ln.get("timestamp"), ln.get("sessionId", "")
        if not ts:
            continue
        stamps.setdefault(sid, []).append(ts)
        if is_human(ln):
            out.append(E.make(ticket, "touch", ts, "you", repo, None, {"session": sid[:8]}, "transcript", ln.get("uuid", "")))
        m = ln.get("message") or {}
        if ln.get("type") == "assistant" and m.get("usage") and m.get("id"):
            seen[(sid, m["id"])] = (ts, m.get("model", "?"), m["usage"])  # a message streams as several lines; the last one is final
    for (sid, _), (ts, model, u) in seen.items():
        cc = u.get("cache_creation") or {}
        k = (sid, model, hour(ts))
        if model == "<synthetic>":
            continue  # the client's own filler messages, no tokens
        a = usage.setdefault(k, {"in": 0, "out": 0, "cache_read": 0, "cache_write_1h": 0, "cache_write_5m": 0})
        a["in"] += u.get("input_tokens", 0)
        a["out"] += u.get("output_tokens", 0)
        a["cache_read"] += u.get("cache_read_input_tokens", 0)
        a["cache_write_1h"] += cc.get("ephemeral_1h_input_tokens", 0)
        a["cache_write_5m"] += cc.get("ephemeral_5m_input_tokens", 0) if cc else u.get("cache_creation_input_tokens", 0)
    for (sid, model, h), a in usage.items():
        out.append(E.make(ticket, "usage", h, "agent", repo, None, {"model": model, **a}, "transcript", sid + model))
    for sid, tss in stamps.items():
        secs = {}
        ts_sorted = sorted(E.parse_ts(t) for t in tss)
        for a, b in zip(ts_sorted, ts_sorted[1:]):
            d = (b - a).total_seconds()
            if d <= GAP:
                h = a.strftime("%Y-%m-%dT%H:00:00Z")
                secs[h] = secs.get(h, 0) + d
        for h, s in secs.items():
            out.append(E.make(ticket, "agent_active", h, "agent", repo, None, {"seconds": round(s)}, "transcript", sid))
    return out


def read_lines(root):
    for dp, _, fs in os.walk(root):
        for f in fs:
            if f.endswith(".jsonl"):
                with open(os.path.join(dp, f)) as fh:
                    for line in fh:
                        try:
                            yield json.loads(line)
                        except ValueError:
                            pass


def backfill(projects=None):
    projects = projects or os.path.expanduser("~/.claude/projects")
    added = total = tickets = 0
    for name in sorted(os.listdir(projects)):
        tk = ticket_of_dir(name)
        if not tk or "-worktrees-" not in name or "scratchpad" in name:
            continue
        tickets += 1
        repo = name.split("-worktrees-", 1)[1].rsplit("-" + tk, 1)[0]
        for e in events_from_lines(list(read_lines(os.path.join(projects, name))), tk, repo):
            total += 1
            added += E.append(e)
    return tickets, total, added


if __name__ == "__main__":
    print("%d worktrees, %d events, %d new" % backfill())
