#!/usr/bin/env python3
"""Turn a copy of Herdr's shipped `main` layout into the `ranch` layout.

usage: ranch_layout.py <base-layout.json> <out.json>
       ranch_layout.py --same <a.json> <b.json>   exit 0 if equal (key order, float noise and `cloned_from` ignored)

Edits (the same ones the hand-made ranch.json has, so no shipped layout text is stored in git):
  - sidebar mod  sheet-side -> sheet-side-ranch   (context size, keep-warm)
  - pane header  sheet-pane -> sheet-pane-zoom    (zoom-aware header)
  - an `inspector` block (mod agent-inspector) as the 2nd entry of the `panel-body` stack
  - a `tickets` block (mod ticket-board, compact) as the 3rd entry of the same stack
Idempotent: running it on an already-converted file changes nothing.
"""
import json, sys

SWAP = {"sheet-side": "sheet-side-ranch", "sheet-pane": "sheet-pane-zoom"}
INSPECTOR = {"id": "inspector", "type": "block", "content": {"mod": "agent-inspector"}}
TICKETS = {"id": "tickets", "type": "block", "content": {"mod": "ticket-board", "props": {"compact": True}}}


def walk(n):
    if isinstance(n, dict):
        c = n.get("content")
        if isinstance(c, dict) and c.get("mod") in SWAP:
            c["mod"] = SWAP[c["mod"]]
        if n.get("id") == "panel-body" and n.get("type") == "stack":
            kids = n.setdefault("children", [])
            if not any(k.get("id") == "inspector" for k in kids):
                kids.insert(1, json.loads(json.dumps(INSPECTOR)))
            if not any(k.get("id") == "tickets" for k in kids):
                kids.insert(2, json.loads(json.dumps(TICKETS)))
        for v in n.values():
            walk(v)
    elif isinstance(n, list):
        for v in n:
            walk(v)


def main(src, dst):
    d = json.load(open(src))
    walk(d)
    d.setdefault("cloned_from", {"name": "main", "version": "0.1.20"})
    with open(dst, "w") as f:
        json.dump(d, f, indent=2)
        f.write("\n")


def same(a, b):
    def norm(p):
        d = json.load(open(p), parse_float=lambda x: round(float(x), 4))
        d.pop("cloned_from", None)
        return d
    return norm(a) == norm(b)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--same":
        sys.exit(0 if same(*sys.argv[2:]) else 1)
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
