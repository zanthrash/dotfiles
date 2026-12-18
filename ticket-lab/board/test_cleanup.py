import os, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import cleanup

PR = {"state": "MERGED", "head": "abc", "number": 1}


def row(**kw):
    base = {"pr": dict(PR), "dirty": False, "unpushed": 0, "head": "abc", "path": "/w/x", "branch": "b"}
    base.update(kw)
    return base


class Verdict(unittest.TestCase):
    def ok(self, r, busy=frozenset(), stacked=False):
        return cleanup.verdict(r, busy, stacked)

    def test_clean_merged_is_ok(self):
        self.assertEqual(self.ok(row()), (True, "merged and clean"))

    def test_each_blocker(self):
        self.assertFalse(self.ok(row(pr=None))[0])
        self.assertFalse(self.ok(row(pr={**PR, "state": "OPEN"}))[0])
        self.assertFalse(self.ok(row(dirty=True))[0])
        self.assertFalse(self.ok(row(unpushed=None, head="zzz"))[0])   # no upstream and moved: cannot prove it is pushed
        self.assertFalse(self.ok(row(unpushed=2, head="zzz"))[0])
        self.assertFalse(self.ok(row(head="zzz"))[0])         # commits added after the PR head
        self.assertFalse(self.ok(row(), stacked=True)[0])
        self.assertFalse(self.ok(row(), stacked=None)[0])     # unknown means unsafe
        self.assertFalse(self.ok(row(), busy=None)[0])
        self.assertFalse(self.ok(row(), busy={"/w/x/sub"})[0])

    def test_no_upstream_is_fine_at_the_prs_final_commit(self):
        # the tip is the merged PR's head, which GitHub has: an agent branch pushed without -u is safe to remove
        self.assertTrue(self.ok(row(unpushed=None))[0])
        self.assertTrue(self.ok(row(unpushed=2))[0])
        self.assertFalse(self.ok(row(unpushed=None, dirty=True))[0])

    def test_who_names_processes_in_the_worktree(self):
        import subprocess as sp
        p = sp.Popen(["sleep", "5"], cwd=tempfile.gettempdir())
        try:
            here = os.path.realpath(tempfile.gettempdir())
            self.assertIn(f"sleep pid {p.pid}", cleanup.who({"path": here}, {here: [str(p.pid)]}))
            self.assertEqual(cleanup.who({"path": "/nowhere"}, {here: [str(p.pid)]}), "")
        finally:
            p.kill(); p.wait()

    def test_busy_elsewhere_is_fine(self):
        self.assertTrue(self.ok(row(), busy={"/w/other"})[0])


class Assess(unittest.TestCase):
    def test_soft_problems_are_listed_not_refused(self):
        here = os.path.realpath(os.path.dirname(__file__))
        hard, ask = cleanup.assess(row(path=here, dirty=True, unpushed=2, head="zzz"), {here: ["1"]}, False)
        self.assertIsNone(hard)
        self.assertEqual([k for k, _ in ask], ["changes", "commits", "processes"])

    def test_hard_problems_stay_hard_even_with_soft_ones(self):
        self.assertEqual(cleanup.assess(row(dirty=True), {}, True), ("an open PR is stacked on it", []))
        self.assertEqual(cleanup.assess(row(pr=None), {}, False), ("no PR", []))
        self.assertEqual(cleanup.assess(row(), None, False)[0], "could not check for running processes")

    def test_clean_has_nothing_to_ask(self):
        self.assertEqual(cleanup.assess(row(), {}, False), (None, []))


class Stop(unittest.TestCase):
    def test_stops_only_processes_inside_the_worktree(self):
        with tempfile.TemporaryDirectory() as d:
            d = os.path.realpath(d)
            # an orphan (not our child), as real processes are: a killed child would linger as a zombie and look alive
            pid = int(subprocess.run(["sh", "-c", "sleep 30 >/dev/null 2>&1 & echo $!"], cwd=d, capture_output=True, text=True).stdout)
            outside = subprocess.Popen(["sleep", "30"])
            try:
                left = cleanup.stop({"path": d}, {d: [str(pid)]})
                self.assertEqual(left, set())
                self.assertIsNone(outside.poll())
            finally:
                outside.kill(); outside.wait()


class Remove(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")
        self.repo = os.path.join(self.d.name, "r"); os.makedirs(self.repo)
        self.g = lambda *a, cwd=None: subprocess.run(["git", *a], cwd=cwd or self.repo, check=True, capture_output=True, text=True, env=env)
        self.g("init", "-q", "-b", "main"); self.g("commit", "-q", "--allow-empty", "-m", "i")
        self.wt = os.path.join(self.d.name, "wt")
        self.g("worktree", "add", "-q", "-b", "T-1-x", self.wt)

    def tearDown(self):
        self.d.cleanup()

    def r(self):
        return {"repo_path": self.repo, "path": self.wt, "branch": "T-1-x"}

    def test_removes_worktree_and_branch(self):
        steps = cleanup.remove(self.r(), remote=False)
        self.assertTrue(all(ok for _, ok, _ in steps), steps)
        self.assertFalse(os.path.exists(self.wt))
        self.assertNotIn("T-1-x", self.g("branch").stdout)

    def test_refuses_dirty_worktree(self):
        open(os.path.join(self.wt, "f"), "w").write("x")
        subprocess.run(["git", "-C", self.wt, "add", "f"], check=True)
        steps = cleanup.remove(self.r(), remote=False)
        self.assertEqual([(w, ok) for w, ok, _ in steps], [("worktree", False)])
        self.assertTrue(os.path.exists(self.wt))
        self.assertIn("T-1-x", self.g("branch").stdout)       # branch kept when worktree was kept

    def test_half_removed_worktree_is_pruned_and_branch_deleted(self):
        os.remove(os.path.join(self.wt, ".git"))               # what git leaves when it could not delete the folder
        open(os.path.join(self.wt, "left.txt"), "w").write("x")
        steps = cleanup.remove(self.r(), remote=False)
        self.assertEqual([(w, ok) for w, ok, _ in steps], [("worktree", True), ("branch", True)], steps)
        self.assertNotIn(self.wt, self.g("worktree", "list").stdout)
        self.assertNotIn("T-1-x", self.g("branch").stdout)

    def test_force_removes_dirty_worktree_and_branch(self):
        open(os.path.join(self.wt, "f"), "w").write("x")
        subprocess.run(["git", "-C", self.wt, "add", "f"], check=True)
        steps = cleanup.remove(self.r(), remote=False, force=True)
        self.assertTrue(all(ok for _, ok, _ in steps), steps)
        self.assertFalse(os.path.exists(self.wt))


if __name__ == "__main__":
    unittest.main()


class SelectTest(unittest.TestCase):
    ROWS = [{"repo": "experience-marketplace", "branch": "a"}, {"repo": "experience-marketplace", "branch": "b"}, {"repo": "other", "branch": "a"}]

    def test_repo_and_branch_scope(self):
        self.assertEqual(len(cleanup.select(self.ROWS, "experience")), 2)
        self.assertEqual(cleanup.select(self.ROWS, "experience", "b"), [self.ROWS[1]])
        self.assertEqual(len(cleanup.select(self.ROWS)), 3)
