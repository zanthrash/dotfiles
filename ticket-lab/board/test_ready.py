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


class Jira(unittest.TestCase):
    """Shapes copied from a real acli run on an epic (status.statusCategory.key, issuelinks inward 'is blocked by')."""
    ISSUES = [
        {"key": "EMFTD-146", "fields": {"summary": "rule", "status": {"statusCategory": {"key": "new"}}, "issuelinks": []}},
        {"key": "EMFTD-122", "fields": {"summary": "wip", "status": {"statusCategory": {"key": "indeterminate"}}}},
        {"key": "EMFTD-119", "fields": {"summary": "docs", "status": {"statusCategory": {"key": "done"}}}},
        {"key": "EMFTD-152", "fields": {"summary": "flip", "status": {"statusCategory": {"key": "new"}}, "issuelinks": [
            {"type": {"name": "Blocks", "inward": "is blocked by"}, "inwardIssue": {"key": "EMFTD-146"}},
            {"type": {"name": "Blocks", "inward": "is blocked by"}, "inwardIssue": {"key": "EMFTD-119"}},
            {"type": {"name": "Relates", "inward": "relates to"}, "inwardIssue": {"key": "EMFTD-999"}}]}},
    ]

    def test_parse_and_classify(self):
        ts, active = ready.jira_tickets(self.ISSUES)
        self.assertEqual(active, {"EMFTD-122"})
        self.assertEqual(ts[3]["blocked_by"], ["EMFTD-146", "EMFTD-119"])   # Relates link ignored
        rows = ready.classify(ts, merged=set(), inflight=active)
        st = {r["id"]: r["state"] for r in rows}
        self.assertEqual((st["EMFTD-119"], st["EMFTD-122"], st["EMFTD-146"], st["EMFTD-152"]), ("done", "in-flight", "ready", "waiting"))
        rows = ready.classify(ts, merged={"EMFTD-146"}, inflight=active)
        self.assertEqual({r["id"]: r["state"] for r in rows}["EMFTD-152"], "ready")

    def test_slug(self):
        self.assertEqual(ready.jira_slug("EMFTD-123", "[layering][move] Move dayjs-locale from shared/ui to platform/i18n"), "EMFTD-123-move-dayjs-locale-from-shared-ui-to")
        self.assertEqual(ready.jira_slug("EMFTD-1", "[x]"), "EMFTD-1")

    def test_fetch_pages_and_auth(self):
        calls = []
        pages = [{"issues": [{"key": "A-1"}], "nextPageToken": "p2", "isLast": False}, {"issues": [{"key": "A-2"}], "isLast": True}]
        def get(url, user, token):
            calls.append((url, user, token))
            return pages[len(calls) - 1]
        got = ready.fetch_epic("A-9", get=get, cfg=("https://x.atlassian.net", "u", "t"))
        self.assertEqual([i["key"] for i in got], ["A-1", "A-2"])
        self.assertIn("parent+%3D+A-9", calls[0][0])
        self.assertIn("nextPageToken=p2", calls[1][0])
        with self.assertRaises(SystemExit):
            ready.fetch_epic("A-9", get=lambda *a: {"issues": [], "isLast": True}, cfg=("u", "u", "t"))   # empty answer is an error
        with self.assertRaises(SystemExit):
            ready.fetch_epic("a-9 OR 1=1", get=get, cfg=("u", "u", "t"))   # bad key never reaches JQL

    def test_config_file_and_perms(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "jira.env")
            open(p, "w").write("export JIRA_URL='https://x.atlassian.net/'\nJIRA_USERNAME=me\nJIRA_API_TOKEN=tok\n")
            os.chmod(p, 0o644)
            with self.assertRaises(SystemExit):
                ready.jira_config(p, environ={})          # group/world readable: refused
            os.chmod(p, 0o600)
            self.assertEqual(ready.jira_config(p, environ={}), ("https://x.atlassian.net", "me", "tok"))
            self.assertEqual(ready.jira_config(p, environ={"JIRA_USERNAME": "other"})[1], "other")   # env wins
            with self.assertRaises(SystemExit):
                ready.jira_config(os.path.join(d, "none"), environ={})

    def test_remember_and_forget_epics(self):
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["git", "init", "-q", d], check=True)
            self.assertEqual(ready.read_epics(d), [])
            ready.remember_epic(d, "EMFTD-116"); ready.remember_epic(d, "EMFTD-116"); ready.remember_epic(d, "ABC-2")
            self.assertEqual(ready.read_epics(d), ["EMFTD-116", "ABC-2"])   # no duplicates, order kept
            self.assertTrue(os.path.isfile(os.path.join(d, ".git", "ticket-lab-epics")))
            ready.forget_epics(d)
            self.assertEqual(ready.read_epics(d), [])
            ready.forget_epics(d)   # forgetting nothing is fine

    def test_branch_key(self):
        self.assertEqual(ready.jira_ids("EMFTD-123-move-x"), "EMFTD-123")
        self.assertEqual(ready.jira_ids("zan/EMFTD-123-move-x"), "EMFTD-123")
        self.assertIsNone(ready.jira_ids("ticket-10-x"))
        self.assertIsNone(ready.jira_ids("feature/emftd-1"))


if __name__ == "__main__":
    unittest.main()
