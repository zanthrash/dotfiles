import os, tempfile, unittest, json
import events, log_event


class LogEvent(unittest.TestCase):
    def test_logs_each_kind_and_rejects_others(self):
        with tempfile.TemporaryDirectory() as d:
            os.environ["TICKET_LAB_EVENTS"] = d
            try:
                self.assertEqual(log_event.main(["x", "T-1", "rebase", "7", "why"]), 0)
                self.assertEqual(log_event.main(["x", "T-1", "reply"]), 0)
                self.assertEqual(log_event.main(["x", "T-1", "bogus"]), 2)
                es = [json.loads(l) for l in open(os.path.join(d, "T-1.jsonl"))]
            finally:
                del os.environ["TICKET_LAB_EVENTS"]
        self.assertEqual([(e["kind"], e["actor"], e["pr"]) for e in es], [("rebase", "agent", 7), ("reply", "agent", None)])


if __name__ == "__main__":
    unittest.main()
