import os, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import backfill as B, events as E

PR = {"number": 4318, "title": "feat(EMFTD-122): x", "headRefName": "EMFTD-122-x", "createdAt": "2026-12-02T10:00:00Z", "mergedAt": "2026-12-06T10:00:00Z", "closedAt": "2026-12-06T10:00:00Z",
      "state": "MERGED", "isDraft": False, "changedFiles": 3, "additions": 10, "deletions": 2,
      "commits": [{"authoredDate": "2026-12-02T08:00:00Z", "committedDate": "2026-12-09T08:00:00Z"}, {"authoredDate": "2026-12-03T10:00:00Z"}],
      "reviews": [{"author": {"login": "dana"}, "state": "CHANGES_REQUESTED", "submittedAt": "2026-12-03T09:00:00Z"},
                  {"author": {"login": "dana"}, "state": "APPROVED", "submittedAt": "2026-12-04T10:00:00Z"},
                  {"author": {"login": "me"}, "state": "COMMENTED", "submittedAt": "2026-12-03T09:30:00Z"}],
      "comments": [{"author": {"login": "qlty-bot[bot]"}, "createdAt": "2026-12-02T11:00:00Z"}]}


class Backfill(unittest.TestCase):
    def test_ticket_from_branch_or_title(self):
        self.assertEqual(B.ticket_of({"headRefName": "EMFTD-122-x", "title": ""}), "EMFTD-122")
        self.assertEqual(B.ticket_of({"headRefName": "fix-thing", "title": "[ABC-9] y"}), "ABC-9")
        self.assertIsNone(B.ticket_of({"headRefName": "fix", "title": "y"}))

    def test_holders_follow_the_review_story(self):
        evs = B.events_from_pr(PR, "r", "me")
        holds = [e["detail"]["who"] for e in sorted(evs, key=lambda e: e["ts"]) if e["kind"] == "hold"]
        self.assertEqual(holds, ["agent", "reviewers", "agent", "reviewers", "you"])  # feedback, then a push, then approval
        iv = E.intervals(evs, E.parse_ts("2026-12-20T00:00:00Z"))
        self.assertEqual(iv[-1][0], "you")
        self.assertEqual(iv[-1][2], E.parse_ts("2026-12-06T10:00:00Z"))  # merged stops the clock
        self.assertEqual(sum(e["kind"] == "review_approved" for e in evs), 1)

    def test_comment_with_no_following_push_is_not_agent_work(self):
        pr = {**PR, "reviews": [{"author": {"login": "dana"}, "state": "COMMENTED", "submittedAt": "2026-12-05T09:00:00Z"}], "commits": [{"authoredDate": "2026-12-02T08:00:00Z"}]}
        holds = [e["detail"]["who"] for e in sorted(B.events_from_pr(pr, "r", "me"), key=lambda e: e["ts"]) if e["kind"] == "hold"]
        self.assertEqual(holds, ["agent", "reviewers"])

    def test_own_and_bot_comments_are_not_feedback(self):
        evs = B.events_from_pr(PR, "r", "me")
        self.assertFalse(any(e["detail"].get("by") == "me" for e in evs))

    def test_bot_reviews_are_flagged(self):
        pr = {**PR, "reviews": [{"author": {"login": "unblocked"}, "state": "COMMENTED", "submittedAt": "2026-12-03T09:00:00Z"}]}
        e = [x for x in B.events_from_pr(pr, "r", "me") if x["kind"] == "review_commented"][0]
        self.assertTrue(e["detail"]["bot"])

    def test_fresh_filters_by_updated_at(self):
        from datetime import datetime, timezone
        now = datetime(2026, 12, 14, tzinfo=timezone.utc)
        self.assertTrue(B.fresh({"updatedAt": "2026-12-10T00:00:00Z"}, 7, now))
        self.assertFalse(B.fresh({"updatedAt": "2026-11-01T00:00:00Z"}, 7, now))
        self.assertTrue(B.fresh({"updatedAt": "2026-01-01T00:00:00Z"}, 0, now))

    def test_ids_are_stable(self):
        self.assertEqual([e["id"] for e in B.events_from_pr(PR, "r", "me")], [e["id"] for e in B.events_from_pr(PR, "r", "me")])


if __name__ == "__main__":
    unittest.main()
