import json, os, tempfile, unittest
os.environ["TICKET_LAB_BABYSIT"] = tempfile.mkdtemp()
import reply as R

LIVE = {"resolved": False, "answered": False}
DRAFT = {"class": "opinion", "reply": "Keeping it."}

class T(unittest.TestCase):
    def test_refuses_everything_but_a_ready_pushback(self):
        self.assertIsNone(R.refuse(LIVE, DRAFT))
        self.assertIn("resolved", R.refuse(None, DRAFT))
        self.assertIn("resolved", R.refuse({**LIVE, "resolved": True}, DRAFT))
        self.assertIn("already", R.refuse({**LIVE, "answered": True}, DRAFT))
        self.assertIn("no drafted", R.refuse(LIVE, None))
        self.assertIn("no drafted", R.refuse(LIVE, {**DRAFT, "reply": " "}))
        self.assertIn("locked", R.refuse(LIVE, {**DRAFT, "class": "true_miss"}))
        self.assertIsNone(R.refuse(LIVE, {**DRAFT, "class": "true_miss"}, fix_live=True))  # pushed fix unlocks it
    def test_commit_must_be_a_sha(self):
        self.assertEqual(R.main(["/x", "1", "T", "--commit", "main; rm"]), 2)
    def test_log_appends_one_line_per_action(self):
        R.log_action({"pr": 1, "act": "reply"}); R.log_action({"pr": 2, "act": "reply"})
        lines = open(os.path.join(os.environ["TICKET_LAB_BABYSIT"], "actions.jsonl")).read().splitlines()
        self.assertEqual([json.loads(l)["pr"] for l in lines], [1, 2])

if __name__ == "__main__":
    unittest.main()
