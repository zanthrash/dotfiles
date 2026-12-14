import os, sys, tempfile, unittest
from datetime import datetime, timezone
sys.path.insert(0, os.path.dirname(__file__))
import report as R, events as E

NOW = datetime(2026, 12, 14, tzinfo=timezone.utc)


class Report(unittest.TestCase):
    def setUp(self):
        os.environ["TICKET_LAB_EVENTS"] = os.path.join(tempfile.mkdtemp(), "events")

    def test_render_is_one_page_with_data_and_no_script_breakout(self):
        evs = [E.make("A-</script>-1", "pr_opened", "2026-12-10T10:00:00Z", detail={"title": "x</script><b>"}),
               E.make("A-1", "merged", "2026-12-11T10:00:00Z", "you")]
        html = R.render(R.build(evs, NOW, epic={}))
        self.assertEqual(html.count("</script>"), 1)  # only the real closing tag
        self.assertIn("Weekly report", html)
        self.assertIn("merged_by_week", html)

    def test_build_counts_merged_per_week_oldest_first(self):
        evs = [E.make("A-1", "merged", "2026-12-12T10:00:00Z", "you"), E.make("A-2", "merged", "2026-12-01T10:00:00Z", "you")]
        d = R.build(evs, NOW, epic={})
        self.assertEqual(len(d["merged_by_week"]), 10)
        self.assertEqual(d["merged_by_week"][-1], 1)   # this week
        self.assertEqual(d["merged_by_week"][-2], 1)   # last week

    def test_write_report_lands_next_to_the_events(self):
        path = R.write_report(NOW)
        self.assertTrue(os.path.exists(path))
        self.assertIn("reports", path)


if __name__ == "__main__":
    unittest.main()
