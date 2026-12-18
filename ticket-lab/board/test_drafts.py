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

    def test_board_thread_list_joins_drafts_and_hides_resolved(self):
        def tn(tid, body="c", resolved=False, replies=()):
            return {"id": tid, "isResolved": resolved, "isOutdated": False, "path": "a.ts", "line": 1,
                    "comments": {"nodes": [{"author": {"login": "rev", "__typename": "User"}, "body": body, "url": "https://x/" + tid}]},
                    "rest": {"nodes": [{"author": {"login": "rev"}}] + [{"author": {"login": r}} for r in replies]}}
        D.save_draft(11, D.packet(tn("T_miss"), "me"), {**OK, "class": "true_miss"})
        D.save_draft(11, D.packet(tn("T_op"), "me"), OK)
        got = {t["id"]: (t["state"], t["cls"]) for t in D.thread_list(11, [tn("T_miss"), tn("T_op"), tn("T_new"), tn("T_ans", replies=["Me"]), tn("T_res", resolved=True)], "me")}
        self.assertEqual(got, {"T_miss": ("needs-fix", "true miss"), "T_op": ("drafted", "opinion"), "T_new": ("new", None), "T_ans": ("answered", None)})

    def test_pending_skips_answered_drafted_and_resolved(self):
        mk = lambda tid, **k: {"id": tid, "resolved": False, "answered": False, **k}
        got = D.pending([mk("a"), mk("b", answered=True), mk("c", resolved=True), mk("d")], [{"thread": "d"}])
        self.assertEqual([p["id"] for p in got], ["a"])
    def test_ready_lists_unposted_drafts_only(self):
        mk = lambda tid, **k: {"id": tid, "resolved": False, "answered": False, **k}
        ds = [{"thread": "a"}, {"thread": "b"}, {"thread": "c"}, {"thread": "d", "status": "answered"}]
        got = D.ready([mk("a"), mk("b", answered=True), mk("c", resolved=True), mk("d")], ds)
        self.assertEqual([d["thread"] for d in got], ["a"])
    def test_commit_must_be_a_sha(self):
        ok = {"class": "true_miss", "reason": "ran it", "reply": "Changed it."}
        self.assertEqual(D.check_result({**ok, "commit": "abc1234"})["commit"], "abc1234")
        with self.assertRaises(ValueError): D.check_result({**ok, "commit": "main"})

if __name__ == "__main__":
    unittest.main()
