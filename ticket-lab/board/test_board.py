import os, subprocess, sys, tempfile, unittest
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


if __name__ == "__main__":
    unittest.main()
