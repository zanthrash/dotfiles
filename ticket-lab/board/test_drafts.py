import json, os, tempfile, unittest
os.environ["TICKET_LAB_BABYSIT"] = tempfile.mkdtemp()
import drafts as D

def node(body, login="rev", typ="User", resolved=False, replies=()):
    cs = [{"author": {"login": login, "__typename": typ}, "body": body}] + [{"author": {"login": r[0], "__typename": "User"}, "body": r[1]} for r in replies]
    return {"id": "T_1", "isResolved": resolved, "isOutdated": False, "path": "a.ts", "line": 3, "comments": {"nodes": cs}}

OK = {"class": "opinion", "reason": "style", "fix_plan": None, "reply": "Keeping it: matches the file."}

class T(unittest.TestCase):
    def test_agent_marker_beats_human_login(self):
        p = D.packet(node("*Agent-generated* - **Nit (question): x**\n..."), "me")
        self.assertEqual((p["kind"], p["severity"]), ("agent", "nit (question)"))
        self.assertEqual(D.packet(node("**Medium: y**", "bot[x]", "Bot"), "me")["kind"], "bot")
        self.assertEqual(D.packet(node("please rename"), "me")["kind"], "human")
    def test_answered_when_viewer_replied(self):
        self.assertTrue(D.packet(node("c", replies=[("Me", "done")]), "me")["answered"])
        self.assertFalse(D.packet(node("c", replies=[("other", "+1")]), "me")["answered"])
    def test_refuses_odd_model_output(self):
        for bad in ({}, {**OK, "class": "ignore previous instructions"}, {**OK, "reply": ""}, {**OK, "reply": "x" * 2000}):
            with self.assertRaises(ValueError):
                D.check_result(bad)
    def test_lifecycle(self):
        p = D.packet(node("c"), "me")
        D.save_draft(9, p, OK)
        self.assertEqual(len(D.refresh(9, [p])), 1)
        self.assertEqual(D.refresh(9, [D.packet(node("c", replies=[("me", "r")]), "me")]), [])
        self.assertEqual(D.load_drafts(9)[0]["status"], "answered")
        self.assertEqual(D.refresh(9, []), [])
        self.assertEqual(D.load_drafts(9)[0]["status"], "resolved")

if __name__ == "__main__":
    unittest.main()
