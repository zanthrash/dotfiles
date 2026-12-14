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


if __name__ == "__main__":
    unittest.main()
