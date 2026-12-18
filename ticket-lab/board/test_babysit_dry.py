import unittest
from datetime import datetime, timezone
import babysit_dry as b

def pr(**o):
    base = dict(state="OPEN", isDraft=False, review="", checks="PASSING", mergeable="MERGEABLE", mergeState="BLOCKED", threads={"human": 0, "bot": 0})
    return {**base, **o}

def names(p, lane="B", waited=None):
    return [a for a, _ in b.decide(p, lane, waited)]

class T(unittest.TestCase):
    def test_behind_is_not_rebased(self):
        self.assertEqual(names(pr(mergeState="BEHIND")), ["none"])
    def test_conflict_rebases(self):
        self.assertEqual(names(pr(mergeable="CONFLICTING")), ["rebase"])
    def test_failing_names_jobs(self):
        self.assertIn("lint", b.decide(pr(checks="FAILING", failing=["lint"]), "B", None)[0][1])
    def test_lane_c_only_drafts(self):
        self.assertIn("draft only", b.decide(pr(threads={"human": 1, "bot": 0}), "C", None)[0][1])
    def test_ready_only_lane_a(self):
        self.assertIn("mark ready", names(pr(isDraft=True), "A"))
        self.assertNotIn("mark ready", names(pr(isDraft=True), "B"))
    def test_ladder(self):
        self.assertTrue(names(pr(), waited=0.5) == ["nothing"])
        self.assertTrue(names(pr(), waited=1.2)[0] == "draft nudge")
        self.assertTrue(names(pr(), waited=2.2)[0].startswith("draft nudge + who"))
        self.assertTrue(names(pr(), waited=3.1)[0].startswith("PING"))
    def test_approved_green_pings(self):
        self.assertTrue(names(pr(review="APPROVED"))[0].startswith("PING"))
    def test_weekend_skipped(self):
        fri = datetime(2026, 12, 11, 12, tzinfo=timezone.utc); mon = datetime(2026, 12, 14, 12, tzinfo=timezone.utc)
        self.assertAlmostEqual(b.working_days(fri, mon), 0.5 + 0.5, places=2)

    def test_push_restarts_wait(self):
        n = [{"createdAt": "2026-12-14T15:42:19Z"}, {"commit": {"committedDate": "2026-12-14T20:51:19Z"}}, {"createdAt": "2026-12-14T20:54:07Z"}]
        self.assertEqual(b.since_of(n), "2026-12-14T20:54:07Z")
        self.assertIsNone(b.since_of([]))

    def test_suggest(self):
        rules = b.parse_codeowners("# c\n/libs/ @me @amy @bo @cy\n/libs/ui/ @me @bo @dee\n")
        s = b.suggest(["libs/ui/a.ts", "libs/ui/b.ts", "libs/x.ts"], rules, "me", {"Amy"})
        self.assertEqual(s, [("bo", 3, 3), ("dee", 2, 3), ("cy", 1, 3)])  # last rule wins for ui/; author and reviewer dropped

    def test_who_else_splits_asked(self):
        p = pr(suggest=[("amy_rba", 3, 3), ("bo", 1, 3)], requested=["amy_rba"], total_h=60, **{"try": [("dee", 1.0)]})
        why = b.decide(p, "B", 2.5)[0][1]
        self.assertIn("already asked: amy (", why); self.assertIn("ask owners next: bo", why)
        self.assertIn("2d 12h in all", why); self.assertIn("fastest to try: dee 1h", why)

    def test_try_instead_skips_asked_and_slow(self):
        radar = [{"who": "a_rba", "median_h": 1}, {"who": "b", "median_h": 2}, {"who": "c", "median_h": 9}]
        self.assertEqual(b.try_instead(["a_rba"], radar), [("b", 2)])

    def test_snapshot(self):
        s = b.snapshot_item({"number": 7, "url": "u"}, "A-1", "B", [("PING: x", "y"), ("draft nudge", "z")])
        self.assertEqual([a["ping"] for a in s["acts"]], [True, False])
        self.assertTrue(b.snapshot_item({"number": 7}, "A-1", "B", [("nothing", "all quiet")])["quiet"])

if __name__ == "__main__":
    unittest.main()
