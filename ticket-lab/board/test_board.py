import json, os, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import board


def wt(**kw):
    base = {"dirty": False, "unpushed": 0, "ahead": 1, "age_days": 1, "pr": None}
    base.update(kw)
    return base


def pr(**kw):
    base = {"state": "OPEN", "isDraft": False, "checks": "PASSING", "review": ""}
    base.update(kw)
    return base


class TicketKey(unittest.TestCase):
    def test_keys(self):
        self.assertEqual(board.ticket_key("PROJ-123-add-thing"), "PROJ-123")
        self.assertEqual(board.ticket_key("ticket-12-closers"), "ticket-12")
        self.assertEqual(board.ticket_key("feature/foo"), "-")
        self.assertEqual(board.ticket_key(None), "-")


class TicketParts(unittest.TestCase):
    def test_both_keys(self):
        self.assertEqual(board.ticket_parts("PROJ-123-ticket-10-stock-vocab"), ("PROJ-123", "ticket-10"))
        self.assertEqual(board.ticket_key("PROJ-123-ticket-10-stock-vocab"), "ticket-10")

    def test_one_key_or_none(self):
        self.assertEqual(board.ticket_parts("ticket-10-stock-vocab"), (None, "ticket-10"))
        self.assertEqual(board.ticket_parts("PROJ-123-add-thing"), ("PROJ-123", None))
        self.assertEqual(board.ticket_parts("scratch-idea"), (None, None))
        self.assertEqual(board.ticket_parts(None), (None, None))

    def test_no_false_matches(self):
        self.assertEqual(board.ticket_parts("ticket-10x-a"), (None, None))
        self.assertEqual(board.ticket_parts("PROJ-123abc-a"), (None, None))
        self.assertEqual(board.ticket_parts("feature/PROJ-1-a"), (None, None))

    def test_pr_title_fills_a_missing_jira_key(self):
        self.assertEqual(board.ticket_parts("ticket-10-x", "PROJ-7 stock vocabulary Tell"), ("PROJ-7", "ticket-10"))
        self.assertEqual(board.ticket_parts("ticket-10-x", "[PROJ-7] thing"), ("PROJ-7", "ticket-10"))
        self.assertEqual(board.ticket_parts("ticket-10-x", "no key here"), (None, "ticket-10"))
        # the branch wins when both have a key
        self.assertEqual(board.ticket_parts("PROJ-1-ticket-10-x", "PROJ-7 t"), ("PROJ-1", "ticket-10"))


class Stage(unittest.TestCase):
    def test_no_pr(self):
        self.assertEqual(board.stage(wt()), "building")
        self.assertEqual(board.stage(wt(ahead=0)), "empty")
        self.assertEqual(board.stage(wt(age_days=31)), "stale")

    def test_pr_states(self):
        self.assertEqual(board.stage(wt(pr=pr())), "PR: in review")
        self.assertEqual(board.stage(wt(pr=pr(isDraft=True))), "draft PR")
        self.assertEqual(board.stage(wt(pr=pr(checks="FAILING"))), "PR: CI failing")
        self.assertEqual(board.stage(wt(pr=pr(review="CHANGES_REQUESTED"))), "PR: changes requested")
        self.assertEqual(board.stage(wt(pr=pr(review="APPROVED"))), "PR: approved")
        self.assertEqual(board.stage(wt(pr=pr(state="CLOSED"))), "closed")

    def test_merged_safe_only_when_clean(self):
        m = pr(state="MERGED")
        self.assertEqual(board.stage(wt(pr=m)), "merged: safe to remove")
        self.assertEqual(board.stage(wt(pr=m, dirty=True)), "merged: has local work")
        self.assertEqual(board.stage(wt(pr=m, unpushed=2)), "merged: has local work")


class RealGit(unittest.TestCase):
    def test_collect_finds_worktree(self):
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        with tempfile.TemporaryDirectory() as root:
            repo = os.path.join(root, "r")
            os.makedirs(repo)
            g = lambda *a, cwd=repo: subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, env=env)
            g("init", "-q", "-b", "main")
            g("commit", "-q", "--allow-empty", "-m", "i")
            wtp = os.path.join(root, "r-wt")
            g("worktree", "add", "-q", "-b", "PROJ-9-x", wtp)
            open(os.path.join(wtp, "f"), "w").write("x")
            rows = board.collect([root], want_pr=False)
            self.assertEqual(len(rows), 1)
            r = rows[0]
            self.assertEqual((r["repo"], r["ticket"], r["dirty"], r["stage"]), ("r", "PROJ-9", True, "building"))
            self.assertEqual(r["jira"], "PROJ-9")


class TestGraphqlDetails(unittest.TestCase):
    def node(self, **o):
        return {"reviewDecision": "APPROVED", "mergeable": "MERGEABLE", "mergeStateStatus": "CLEAN",
                "commits": {"nodes": [{"commit": {"statusCheckRollup": {"state": "SUCCESS"}}}]}, "reviewThreads": {"nodes": []}, **o}

    def test_maps_review_checks_and_merge_state(self):
        d = board.details_from_graphql(self.node())
        self.assertEqual((d["review"], d["checks"], d["mergeable"], d["mergeState"]), ("APPROVED", "PASSING", "MERGEABLE", "CLEAN"))
        d = board.details_from_graphql(self.node(commits={"nodes": [{"commit": {"statusCheckRollup": {"state": "FAILURE"}}}]}, reviewDecision=None))
        self.assertEqual((d["review"], d["checks"]), ("", "FAILING"))
        self.assertEqual(board.details_from_graphql(self.node(commits={"nodes": []}))["checks"], "NONE")

    def test_threads_split_human_from_bot_and_skip_resolved(self):
        th = lambda resolved, login, typ="User": {"isResolved": resolved, "comments": {"nodes": [{"author": {"login": login, "__typename": typ}}]}}
        d = board.details_from_graphql(self.node(reviewThreads={"nodes": [th(False, "dana"), th(False, "lee"), th(True, "sam"), th(False, "unblocked", "Bot"), th(False, "qlty-bot")]}))
        self.assertEqual(d["threads"], {"human": 2, "bot": 2})

    def test_requested_reviewers_are_people_and_teams(self):
        n = self.node(reviewRequests={"nodes": [{"requestedReviewer": {"login": "dana"}}, {"requestedReviewer": {"slug": "frontend"}}, {"requestedReviewer": {}}, {"requestedReviewer": None}]})
        self.assertEqual(board.details_from_graphql(n)["requested"], ["dana", "frontend"])

    def test_deleted_author_counts_as_human(self):
        t = {"isResolved": False, "comments": {"nodes": [{"author": None}]}}
        self.assertEqual(board.details_from_graphql(self.node(reviewThreads={"nodes": [t]}))["threads"], {"human": 1, "bot": 0})


if __name__ == "__main__":
    unittest.main()


class NeedsYouTest(unittest.TestCase):
    def test_reason_file_wins_unless_pr_merged(self):
        base = {"dirty": False, "unpushed": 0, "age_days": 1, "ahead": 1, "needs_you": "plan approval"}
        self.assertEqual(board.stage({**base, "pr": None}), "needs you")
        self.assertEqual(board.stage({**base, "pr": {"state": "MERGED", "isDraft": False}}), "merged: safe to remove")


class CardTest(unittest.TestCase):
    def _wt(self, files):
        d = tempfile.mkdtemp()
        os.makedirs(os.path.join(d, ".ticket"))
        for name, text in files.items():
            with open(os.path.join(d, ".ticket", name), "w") as f:
                f.write(text)
        return d

    def test_card_is_clipped_and_answer_must_be_alnum(self):
        d = self._wt({"card.json": '{"type":"decision","title":"pick","recommend":"yes","answer":"yes"}'})
        self.assertEqual(board.read_card(d)["answer"], "yes")
        d = self._wt({"card.json": '{"title":"pick","answer":"rm -rf /"}'})
        c = board.read_card(d)
        self.assertIsNone(c["answer"])  # never typed into a terminal
        self.assertEqual(c["type"], "note")

    def test_old_needs_you_line_still_works_and_empty_is_none(self):
        self.assertEqual(board.read_card(self._wt({"needs-you": "plan approval\n"}))["title"], "plan approval")
        self.assertIsNone(board.read_card(self._wt({})))

    def test_agent_state_word_sets_stage_when_no_pr(self):
        self.assertEqual(board.agent_state(self._wt({"state": "Verifying\n"})), "verifying")
        self.assertIsNone(board.agent_state(self._wt({"state": "bogus"})))
        base = {"dirty": False, "unpushed": 0, "age_days": 1, "ahead": 1, "pr": None}
        self.assertEqual(board.stage({**base, "agent_state": "verifying"}), "verifying")


class ProofHonestyTest(unittest.TestCase):
    def _git_wt(self, result=None):
        d = tempfile.mkdtemp()
        for a in (["init", "-q"], ["-c", "user.email=a@b", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "x"]):
            subprocess.run(["git", "-C", d] + a, check=True, capture_output=True)
        os.makedirs(os.path.join(d, ".ticket", "proof"))
        if result is not None:
            with open(os.path.join(d, ".ticket", "proof", "result.json"), "w") as f:
                json.dump(result, f)
        return d

    def test_no_result_means_not_ok(self):
        self.assertEqual(board.proof_ok(self._git_wt()), (False, "no proof run"))

    def test_matching_fingerprint_ok_and_edit_makes_it_stale(self):
        d = self._git_wt()
        with open(os.path.join(d, ".ticket", "proof", "result.json"), "w") as f:
            json.dump({"status": "proven", "fingerprint": board.fingerprint(d)}, f)
        self.assertEqual(board.proof_ok(d), (True, ""))
        with open(os.path.join(d, "a.txt"), "w") as f:
            f.write("x")
        subprocess.run(["git", "-C", d, "add", "-N", "a.txt"], check=True)
        self.assertFalse(board.proof_ok(d)[0])

    def test_not_proven_and_card_context(self):
        d = self._git_wt({"status": "not-proven", "fingerprint": "x"})
        self.assertEqual(board.proof_ok(d), (False, "proof said not-proven"))
        with open(os.path.join(d, ".ticket", "card.json"), "w") as f:
            json.dump({"title": "t", "context": ["a", "b"]}, f)
        self.assertEqual(board.read_card(d)["context"], ["a", "b"])
