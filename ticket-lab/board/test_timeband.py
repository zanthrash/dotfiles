import os, sys, unittest
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
import timeband as TB, events as E

NOW = datetime(2026, 12, 14, tzinfo=timezone.utc)


def hold(tk, ts, who):
    return E.make(tk, "hold", ts, detail={"who": who}, key=ts + who)


class Timeband(unittest.TestCase):
    def test_segments_are_clipped_to_the_window(self):
        evs = [hold("A-1", "2026-11-01T00:00:00Z", "agent"), hold("A-1", "2026-12-12T00:00:00Z", "reviewers")]
        seg = TB.bands(evs, NOW, 14)["A-1"]["segments"]
        self.assertEqual([s[0] for s in seg], ["agent", "reviewers"])
        self.assertEqual(seg[0][1], TB.ms(datetime(2026, 11, 30, tzinfo=timezone.utc)))  # started before the window: clipped to its start
        self.assertEqual(seg[-1][2], TB.ms(NOW))

    def test_abandoned_open_ticket_is_left_out_but_a_merged_one_stays(self):
        old = [hold("A-1", "2026-11-01T00:00:00Z", "reviewers")]
        self.assertEqual(TB.bands(old, NOW, 60), {})
        merged = old + [E.make("A-1", "merged", "2026-12-05T00:00:00Z", "you")]
        self.assertTrue(TB.bands(merged, NOW, 30)["A-1"]["done"])

    def test_touches_in_window_only(self):
        evs = [hold("A-1", "2026-12-10T00:00:00Z", "agent"), E.make("A-1", "touch", "2026-12-11T00:00:00Z", "you"), E.make("A-1", "touch", "2026-10-01T00:00:00Z", "you")]
        self.assertEqual(len(TB.bands(evs, NOW, 14)["A-1"]["touches"]), 1)

    def test_radar_needs_two_reviews_and_skips_bots(self):
        def rev(tk, ts, who, bot=False):
            return E.make(tk, "review_approved", ts, "reviewer", detail={"by": who, "bot": bot}, key=who + tk)
        evs = []
        for tk in ("A-1", "A-2"):
            evs += [hold(tk, "2026-12-10T00:00:00Z", "reviewers"), rev(tk, "2026-12-10T02:00:00Z", "fast"), rev(tk, "2026-12-11T00:00:00Z", "slow")]
        evs += [hold("A-3", "2026-12-10T00:00:00Z", "reviewers"), rev("A-3", "2026-12-10T01:00:00Z", "once"), rev("A-3", "2026-12-10T01:00:00Z", "robot", True)]
        r = TB.radar(evs, NOW)
        self.assertEqual([(x["who"], x["reviews"], x["median_h"]) for x in r], [("fast", 2, 2.0), ("slow", 2, 24.0)])

    def test_baseline_is_median_reviewer_hold_of_merged_prs(self):
        evs = [hold("A-1", "2026-12-01T00:00:00Z", "reviewers"), E.make("A-1", "merged", "2026-12-02T00:00:00Z", "you"),
               hold("A-2", "2026-12-01T00:00:00Z", "reviewers"), E.make("A-2", "merged", "2026-12-04T00:00:00Z", "you")]
        self.assertEqual(TB.baseline_review_hours(evs, NOW), 48.0)
        self.assertIsNone(TB.baseline_review_hours([], NOW))


if __name__ == "__main__":
    unittest.main()
