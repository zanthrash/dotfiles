import os, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import ready

T = lambda n, status="ready-for-agent", blocked=(), title=None: {
    "id": f"ticket-{n:02d}", "num": n, "title": title or f"t{n}", "status": status,
    "blocked_by": [f"ticket-{b:02d}" for b in blocked], "file": ""}
state = lambda rows, n: next(r for r in rows if r["id"] == f"ticket-{n:02d}")["state"]


class Parse(unittest.TestCase):
    def test_bold_and_plain_fields(self):
        t = ready.parse_ticket("10-x.md", "# 10: Stock vocab\n\n**Blocked by:** 09 Scaffold, 11 Openers\n\n**Status:** ready-for-agent\n")
        self.assertEqual((t["id"], t["title"], t["status"], t["blocked_by"]), ("ticket-10", "Stock vocab", "ready-for-agent", ["ticket-09", "ticket-11"]))
        r = ready.parse_ticket("01-r.md", "# Research\n\nType: research\nStatus: resolved\n")
        self.assertEqual((r["id"], r["status"], r["blocked_by"]), ("ticket-01", "resolved", []))

    def test_none_and_missing(self):
        self.assertEqual(ready.parse_ticket("09-x.md", "# 9\n**Blocked by:** None (can start immediately).\n")["blocked_by"], [])
        self.assertEqual(ready.parse_ticket("09-x.md", "# 9\n")["status"], "unknown")
        self.assertIsNone(ready.parse_ticket("README.md", "x"))


class Classify(unittest.TestCase):
    def test_fan_out_after_scaffold_merges(self):
        ts = [T(9), T(10, blocked=[9]), T(11, blocked=[9]), T(22, blocked=[10, 11])]
        rows = ready.classify(ts, merged=set(), inflight=set())
        self.assertEqual([state(rows, n) for n in (9, 10, 11, 22)], ["ready", "waiting", "waiting", "waiting"])
        rows = ready.classify(ts, merged={"ticket-09"}, inflight=set())
        self.assertEqual([state(rows, n) for n in (9, 10, 11, 22)], ["done", "ready", "ready", "waiting"])

    def test_fan_in_never_ready_until_every_blocker_merged(self):
        ts = [T(9), T(10, blocked=[9]), T(11, blocked=[9]), T(22, blocked=[10, 11])]
        rows = ready.classify(ts, merged={"ticket-09"}, inflight={"ticket-10", "ticket-11"})
        self.assertEqual(state(rows, 22), "waiting")   # two unmerged blockers: cannot stack on both
        rows = ready.classify(ts, merged={"ticket-09", "ticket-10"}, inflight={"ticket-11"})
        self.assertEqual(state(rows, 22), "stackable")  # exactly one left, and it is in flight

    def test_single_open_blocker_in_flight_is_stackable(self):
        ts = [T(9), T(10, blocked=[9])]
        rows = ready.classify(ts, merged=set(), inflight={"ticket-09"})
        self.assertEqual((state(rows, 10), rows[1]["on"]), ("stackable", "ticket-09"))

    def test_at_most_three_siblings_per_parent(self):
        ts = [T(9)] + [T(n, blocked=[9]) for n in range(10, 16)]
        rows = ready.classify(ts, merged=set(), inflight={"ticket-09"})
        self.assertEqual([state(rows, n) for n in range(10, 16)], ["stackable"] * 3 + ["waiting"] * 3)
        rows = ready.classify(ts, merged=set(), inflight={"ticket-09", "ticket-10"})   # one already stacked: two places left
        self.assertEqual([state(rows, n) for n in range(10, 16)], ["in-flight", "stackable", "stackable", "waiting", "waiting", "waiting"])

    def test_stack_depth_is_capped_at_two(self):
        ts = [T(1), T(2, blocked=[1]), T(3, blocked=[2]), T(4, blocked=[3])]
        rows = ready.classify(ts, merged=set(), inflight={"ticket-1".replace("-1", "-01"), "ticket-02", "ticket-03"})
        self.assertEqual(state(rows, 4), "waiting")    # would be depth 3
        rows = ready.classify(ts, merged=set(), inflight={"ticket-01", "ticket-02"})
        self.assertEqual(state(rows, 3), "stackable")  # depth 2
        rows = ready.classify(ts, merged=set(), inflight={"ticket-01"})
        self.assertEqual(state(rows, 3), "waiting")    # blocker 02 not started

    def test_status_gates(self):
        ts = [T(1, status="draft"), T(2, status="resolved"), T(3, blocked=[2])]
        rows = ready.classify(ts, merged=set(), inflight=set())
        self.assertEqual([state(rows, n) for n in (1, 2, 3)], ["not-ready", "done", "ready"])

    def test_inflight_not_offered_again_and_merged_wins(self):
        ts = [T(1), T(2)]
        rows = ready.classify(ts, merged={"ticket-02"}, inflight={"ticket-01", "ticket-02"})
        self.assertEqual([state(rows, 1), state(rows, 2)], ["in-flight", "done"])

    def test_next_up_orders_ready_before_stackable_and_caps(self):
        ts = [T(1), T(2, blocked=[1]), T(3), T(4)]
        rows = ready.classify(ts, merged=set(), inflight={"ticket-01"})
        self.assertEqual([r["id"] for r in ready.next_up(rows, 2)], ["ticket-03", "ticket-04"])
        self.assertEqual([r["id"] for r in ready.next_up(rows, 3)], ["ticket-03", "ticket-04", "ticket-02"])
        self.assertEqual(ready.next_up(rows, 0), [])


class BranchIds(unittest.TestCase):
    def test_ids(self):
        for b, want in [("ticket-10-x", "ticket-10"), ("PROJ-1-ticket-10-x", "ticket-10"), ("origin/ticket-9-y", "ticket-09"), ("scratch", None), ("ticket-10x", None)]:
            self.assertEqual(ready.branch_ids(b), want, b)


class RealGit(unittest.TestCase):
    def test_merged_inflight_and_empty_branch(self):
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        with tempfile.TemporaryDirectory() as d:
            g = lambda *a: subprocess.run(["git", "-C", d, *a], check=True, capture_output=True, env=env)
            g("init", "-q", "-b", "main"); g("commit", "-q", "--allow-empty", "-m", "i")
            g("checkout", "-q", "-b", "ticket-09-scaffold"); g("commit", "-q", "--allow-empty", "-m", "work")
            g("checkout", "-q", "main"); g("merge", "-q", "--no-ff", "ticket-09-scaffold", "-m", "merge")
            g("branch", "ticket-10-fresh")                                   # created, no commits: must NOT count as merged
            g("checkout", "-q", "-b", "PROJ-1-ticket-11-x"); g("commit", "-q", "--allow-empty", "-m", "wip"); g("checkout", "-q", "main")
            merged, inflight = ready.git_facts(d, "main")
            self.assertEqual(merged, {"ticket-09"})
            self.assertEqual(inflight, {"ticket-10", "ticket-11"})


if __name__ == "__main__":
    unittest.main()
