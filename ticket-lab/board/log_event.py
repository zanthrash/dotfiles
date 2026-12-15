"""CLI: append one babysit action (rebase, ci_fix, reply) to the event log, actor agent."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import events
from datetime import datetime, timezone

KINDS = ("rebase", "ci_fix", "reply")


def main(argv):
    if len(argv) < 3 or argv[2] not in KINDS:
        print("usage: log-event <TICKET> <" + "|".join(KINDS) + "> [PR] [note]", file=sys.stderr)
        return 2
    now = datetime.now(timezone.utc)
    ts = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    pr = int(argv[3]) if len(argv) > 3 and argv[3].isdigit() else None
    note = argv[4] if len(argv) > 4 else ""
    ev = events.make(argv[1], argv[2], ts, pr=pr, detail={"note": note}, source="babysit", key=str(now.microsecond))
    print("logged" if events.append(ev) else "duplicate")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
