import os, sys, tempfile, unittest
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
import metrics as M, events as E

NOW = datetime(2026, 12, 14, tzinfo=timezone.utc)


def ev(tk, kind, ts, actor="agent", detail=None, key=""):
    return E.make(tk, kind, ts, actor, "r", None, detail, "t", key)


def ticket(tk, start, opened, who_after, merged=None, extra=()):
    es = [ev(tk, "hold", start, detail={"who": "agent"}), ev(tk, "pr_opened", opened), ev(tk, "hold", opened, detail={"who": "reviewers"})]
    if who_after:
        es.append(ev(tk, "hold", who_after[0], detail={"who": who_after[1]}))
    if merged:
        es.append(ev(tk, "merged", merged, "you"))
    return es + list(extra)


class Metrics(unittest.TestCase):
    def test_counts_and_time_to_pr_in_range(self):
        evs = ticket("A-1", "2026-12-10T08:00:00Z", "2026-12-10T10:00:00Z", None, "2026-12-11T10:00:00Z", extra=[ev("A-1", "touch", "2026-12-10T08:00:00Z", "you")]) + ticket("A-2", "2026-11-01T08:00:00Z", "2026-11-01T09:00:00Z", None)
        s = M.summarize(evs, "week", NOW)
        self.assertEqual((s["prs_opened"], s["prs_merged"], s["median_hours_to_pr"]), (1, 1, 2.0))
        self.assertEqual(M.summarize(evs, "all", NOW)["prs_opened"], 2)

    def test_hold_split_sums_to_one(self):
        evs = ticket("A-1", "2026-12-10T08:00:00Z", "2026-12-10T10:00:00Z", ("2026-12-11T10:00:00Z", "you"), "2026-12-11T20:00:00Z")
        s = M.summarize(evs, "week", NOW)
        self.assertEqual(s["hours"], {"agent": 2.0, "you": 10.0, "reviewers": 24.0})
        self.assertAlmostEqual(sum(s["share"].values()), 1, places=2)

    def test_cost_from_tokens_and_unknown_model_flagged(self):
        d = {"model": "claude-sonnet-5-5", "in": 1_000_000, "out": 1_000_000, "cache_read": 1_000_000, "cache_write_5m": 0, "cache_write_1h": 1_000_000}
        self.assertAlmostEqual(M.cost(d)[0], 2 + 10 + 0.10 + 4)
        self.assertEqual(M.cost({**d, "model": "claude-x"}), (0.0, "claude-x"))

    def test_touches_and_cost_per_pr_only_use_tickets_with_transcripts(self):
        u = {"model": "claude-sonnet-5-5", "in": 0, "out": 1_000_000, "cache_read": 0, "cache_write_5m": 0, "cache_write_1h": 0}
        evs = ticket("A-1", "2026-12-10T08:00:00Z", "2026-12-10T10:00:00Z", None, extra=[ev("A-1", "usage", "2026-12-10T09:00:00Z", detail=u), ev("A-1", "touch", "2026-12-10T09:00:00Z", "you"), ev("A-1", "touch", "2026-12-10T09:01:00Z", "you")]) \
            + ticket("A-2", "2026-12-10T08:00:00Z", "2026-12-10T10:00:00Z", None)
        s = M.summarize(evs, "week", NOW)
        self.assertEqual((s["prs_with_transcripts"], s["touches_per_pr"], s["cost_per_pr_usd_est"]), (1, 2.0, 10.0))

    def test_abandoned_open_ticket_does_not_inflate_hours(self):
        evs = ticket("A-1", "2026-09-01T08:00:00Z", "2026-09-01T10:00:00Z", None)  # never merged, silent for 3 months
        self.assertEqual(M.summarize(evs, "all", NOW)["hours"], {"agent": 0.0, "you": 0.0, "reviewers": 0.0})

    def test_hours_are_clipped_to_the_window(self):
        evs = ticket("A-1", "2026-11-01T08:00:00Z", "2026-11-01T10:00:00Z", None, "2026-12-13T00:00:00Z")  # in review for weeks, merged yesterday
        h = M.summarize(evs, "week", NOW)["hours"]["reviewers"]
        self.assertAlmostEqual(h, 24 * 6, delta=1)

    def test_before_after_split_uses_open_to_merge(self):
        evs = ticket("A-1", "2026-12-01T08:00:00Z", "2026-12-01T18:00:00Z", None, "2026-12-05T18:00:00Z") + ticket("A-2", "2026-12-10T08:00:00Z", "2026-12-10T09:00:00Z", None, "2026-12-11T09:00:00Z")
        ba = M.summarize(evs, "all", NOW)["before_after"]
        self.assertEqual((ba["before"]["median_days_open_to_merge"], ba["after"]["median_days_open_to_merge"]), (4.0, 1.0))

    def test_github_only_ticket_has_no_time_to_pr(self):
        evs = ticket("A-1", "2026-12-10T08:00:00Z", "2026-12-10T10:00:00Z", None)
        self.assertIsNone(M.summarize(evs, "week", NOW)["median_hours_to_pr"])


if __name__ == "__main__":
    unittest.main()
