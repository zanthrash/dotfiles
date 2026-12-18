import os, sys, tempfile, unittest
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
import events as E


def t(s):
    return E.parse_ts(s)


class Events(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.mkdtemp()
        os.environ["TICKET_LAB_EVENTS"] = self.d

    def test_append_is_idempotent(self):
        e = E.make("EMFTD-1", "pr_opened", "2026-12-01T10:00:00Z", pr=5)
        self.assertTrue(E.append(e))
        self.assertFalse(E.append(e))  # backfill rerun
        self.assertEqual(len(E.read("EMFTD-1")), 1)

    def test_same_second_events_with_different_key_both_kept(self):
        E.append(E.make("K-1", "review", "2026-12-01T10:00:00Z", key="a"))
        E.append(E.make("K-1", "review", "2026-12-01T10:00:00Z", key="b"))
        self.assertEqual(len(E.read("K-1")), 2)

    def test_hold_needs_a_known_holder(self):
        with self.assertRaises(ValueError):
            E.append(E.make("K-1", "hold", "2026-12-01T10:00:00Z", detail={"who": "bob"}))

    def test_torn_line_is_skipped(self):
        E.append(E.make("K-1", "pr_opened", "2026-12-01T10:00:00Z"))
        with open(os.path.join(self.d, "K-1.jsonl"), "a") as f:
            f.write('{"id": "x", "ts"')
        self.assertEqual(len(E.read("K-1")), 1)

    def test_intervals_fold_holds_and_run_to_now(self):
        for ts, who in [("2026-12-01T10:00:00Z", "agent"), ("2026-12-01T12:00:00Z", "reviewers"), ("2026-12-01T12:00:00Z", "reviewers"), ("2026-12-02T12:00:00Z", "you")]:
            E.append(E.make("K-1", "hold", ts, detail={"who": who}, key=ts + who + str(len(E.read("K-1")))))
        iv = E.intervals(E.read("K-1"), t("2026-12-02T18:00:00Z"))
        self.assertEqual([(w, (b - a).total_seconds() / 3600) for w, a, b in iv], [("agent", 2), ("reviewers", 24), ("you", 6)])

    def test_touches_count_only_you(self):
        E.append(E.make("K-1", "touch", "2026-12-01T10:00:00Z", actor="you"))
        E.append(E.make("K-1", "ci_failed", "2026-12-01T11:00:00Z", actor="ci"))
        self.assertEqual(len(E.touches(E.read("K-1"))), 1)


if __name__ == "__main__":
    unittest.main()
