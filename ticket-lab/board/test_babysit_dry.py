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

if __name__ == "__main__":
    unittest.main()
