#!/usr/bin/env python3
"""Fake hc / wt / herdr-app for the hcx tests.

Installed (copied) three times under those names in a temp dir placed first on PATH.
Every call is appended as one JSON line to $FAKE_DIR/log.jsonl. Terminals live in
$FAKE_DIR/terminals.json. It never talks to a real hc, wt or herdr-app.
"""
import json
import os
import subprocess
import sys
import time

tool = os.path.basename(sys.argv[0])
args = sys.argv[1:]
fdir = os.environ["FAKE_DIR"]
with open(os.path.join(fdir, "log.jsonl"), "a") as f:
    f.write(json.dumps({"tool": tool, "argv": args}) + "\n")
tfile = os.path.join(fdir, "terminals.json")


def load():
    try:
        with open(tfile) as f:
            return json.load(f)
    except FileNotFoundError:
        return []


def save(ts):
    tmp = f"{tfile}.{os.getpid()}"
    with open(tmp, "w") as f:
        json.dump(ts, f)
    os.replace(tmp, tfile)


def find(ts, key):
    return next((t for t in ts if key in (t.get("name"), t.get("address"))), None)


def labels_arg(argv):
    out = {}
    for i, a in enumerate(argv):
        if a == "--label":
            k, v = argv[i + 1].split("=", 1)
            out[k] = v
    return out


if tool == "hc":
    cmd, rest = args[0], args[1:]
    ts = load()
    if cmd == "ls":
        want = labels_arg(rest)
        hits = [t for t in ts if t["state"] == "live" and all(t["labels"].get(k) == v for k, v in want.items())]
        print(json.dumps({"hidden_finished": 0, "terminals": [
            {"address": t["address"], "agent": "claude-code", "cwd": "/x", "name": t.get("name"),
             "parent": "t1", "state": t["state"], "status": t["status"]["state"], "template": t.get("template"),
             "turn": 0, "where": "repo:x / 1"} for t in hits]}))
    elif cmd == "get":
        if os.environ.get("FAKE_HC_DOWN"):
            print("hc: cannot reach server", file=sys.stderr)
            sys.exit(1)
        t = find(ts, rest[0])
        if not t:
            # like the real hc: error JSON on STDERR, empty stdout
            print(json.dumps({"error": {"kind": "not_found", "message": "no terminal", "hint": "see `hc ls --all`"}}),
                  file=sys.stderr)
            sys.exit(3)
        print(json.dumps(t))
    elif cmd == "run":
        if os.environ.get("FAKE_HC_RUN_FAIL"):
            print("boom", file=sys.stderr)
            sys.exit(1)
        name = rest[rest.index("--name") + 1]
        if find(ts, name):
            print(json.dumps({"error": {"kind": "name_taken", "message": "name in use"}}), file=sys.stderr)
            sys.exit(4)
        pos, i = [], 0
        while i < len(rest):
            if rest[i] in ("--name", "--cwd", "--label"):
                i += 2
            elif rest[i].startswith("--"):
                i += 1
            else:
                pos.append(rest[i])
                i += 1
        addr = f"t{100 + len(ts)}"
        ts.append({"address": addr, "name": name, "state": "live", "template": pos[0], "labels": labels_arg(rest),
                   "status": {"app": "claude-code", "msg": "", "state": "working"},
                   "status_ms": int(time.time() * 1000)})
        save(ts)
        sent = os.environ.get("FAKE_FIRST_SENT", "true") != "false"
        print(json.dumps({"address": addr, "first_message": {"sent": sent, "reason": None if sent else "trust dialog"}}))
    elif cmd == "label":
        if os.environ.get("FAKE_LABEL_FAIL") and rest[0] != os.environ.get("FAKE_LABEL_OK", ""):
            print("label failed", file=sys.stderr)
            sys.exit(1)
        t = find(ts, rest[0])
        k, v = rest[1].split("=", 1)
        t["labels"][k] = v
        save(ts)
    elif cmd == "send":
        pass
    else:
        print("fake hc: unsupported " + cmd, file=sys.stderr)
        sys.exit(9)
elif tool == "wt":
    repo = args[args.index("-C") + 1]
    branch = args[args.index("--create") + 1]
    dest = os.path.join(fdir, "wts", branch.replace("/", "_"))
    subprocess.run(["git", "-C", repo, "worktree", "add", "-q", "-b", branch, dest], check=True)
elif tool == "herdr-app":
    print(json.dumps({"space": "sp8206c15e7722134701ba431b83519f0d", "tab": "tbc4ad4c68151f4c2719eed718e2987ae8",
                      "terminal": "t50"}))
else:
    sys.exit(9)
