import json, os, subprocess, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(__file__))
import submit

ENV = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@t")


def sh(cwd, *a):
    return subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, text=True, env=ENV).stdout.strip()


class Fixture:
    def __init__(self, tickets=None):
        self.tmp = tempfile.TemporaryDirectory()
        self.repo = os.path.join(self.tmp.name, "r")
        os.makedirs(self.repo)
        sh(self.repo, "init", "-q", "-b", "main")
        if tickets:
            d = os.path.join(self.repo, ".scratch", "m", "issues")
            os.makedirs(d)
            for n, blocked in tickets.items():
                open(os.path.join(d, f"{n:02d}-x.md"), "w").write(
                    f"# {n}: t\n\n**Blocked by:** {', '.join(f'{b:02d} t' for b in blocked) or 'None'}\n\n**Status:** ready-for-agent\n")
        sh(self.repo, "add", "-A")
        sh(self.repo, "commit", "-q", "--allow-empty", "-m", "i")

    def wt(self, branch, base="main"):
        p = os.path.join(self.tmp.name, "wt-" + branch.replace("/", "_"))
        sh(self.repo, "worktree", "add", "-q", "-b", branch, p, base)
        return p

    def commit(self, cwd, msg="c"):
        sh(cwd, "commit", "-q", "--allow-empty", "-m", msg)


class ApplyKey(unittest.TestCase):
    def test_renames_and_keeps_the_worktree(self):
        f = Fixture(); w = f.wt("ticket-10-x")
        r = submit.apply_key(w, "PROJ-123")
        self.assertEqual((r["branch"], r["renamed"]), ("PROJ-123-ticket-10-x", True))
        self.assertEqual(sh(w, "rev-parse", "--abbrev-ref", "HEAD"), "PROJ-123-ticket-10-x")
        self.assertIn("PROJ-123-ticket-10-x", sh(f.repo, "worktree", "list"))

    def test_plain_slug_branch(self):
        f = Fixture(); w = f.wt("scratch-idea")
        self.assertEqual(submit.apply_key(w, "PROJ-9")["branch"], "PROJ-9-scratch-idea")

    def test_same_key_is_a_noop_and_a_different_key_is_refused(self):
        f = Fixture(); w = f.wt("PROJ-1-a")
        self.assertFalse(submit.apply_key(w, "PROJ-1")["renamed"])
        self.assertIn("error", submit.apply_key(w, "PROJ-2"))
        self.assertEqual(sh(w, "rev-parse", "--abbrev-ref", "HEAD"), "PROJ-1-a")

    def test_bad_keys_are_refused(self):
        f = Fixture(); w = f.wt("a")
        for bad in ["", "proj-1", "PROJ", "PROJ-1 x", "-x", None]:
            self.assertIn("error", submit.apply_key(w, bad), bad)

    def test_pushed_branch_is_left_alone(self):
        f = Fixture(); w = f.wt("ticket-10-x")
        bare = os.path.join(f.tmp.name, "o.git")
        subprocess.run(["git", "init", "-q", "--bare", bare], check=True)
        sh(f.repo, "remote", "add", "origin", bare)
        sh(w, "push", "-q", "-u", "origin", "ticket-10-x")
        r = submit.apply_key(w, "PROJ-5")
        self.assertFalse(r["renamed"]); self.assertEqual(r["branch"], "ticket-10-x")


class LastKey(unittest.TestCase):
    def test_most_recent_branch_with_a_key(self):
        f = Fixture()
        self.assertIsNone(submit.last_key(f.repo))
        sh(f.repo, "branch", "PROJ-1-old"); sh(f.repo, "checkout", "-q", "-b", "PROJ-2-new")
        subprocess.run(["git", "commit", "-q", "--allow-empty", "-m", "later"], cwd=f.repo, check=True, env=dict(ENV, GIT_COMMITTER_DATE="2099-01-01T00:00:00"))
        sh(f.repo, "checkout", "-q", "main"); sh(f.repo, "branch", "ticket-3-nokey")
        self.assertEqual(submit.last_key(f.repo), "PROJ-2")


    def test_a_branch_with_no_commits_of_its_own_is_not_a_key_source(self):
        f = Fixture()
        sh(f.repo, "branch", "TEST-123-placeholder")        # same tip as main
        self.assertIsNone(submit.last_key(f.repo))
        w = f.wt("PROJ-4-real"); f.commit(w)
        self.assertEqual(submit.last_key(f.repo), "PROJ-4")


class PrBase(unittest.TestCase):
    def test_default_branch_when_nothing_is_stacked(self):
        f = Fixture({9: [], 10: [9]}); w = f.wt("ticket-10-x")
        self.assertEqual(submit.pr_base(w), {"base": "main", "parent": None})

    def test_stacked_on_one_unmerged_blocker(self):
        f = Fixture({9: [], 10: [9]})
        w9 = f.wt("ticket-09-s"); f.commit(w9)
        w10 = f.wt("ticket-10-x", base="ticket-09-s"); f.commit(w10)
        self.assertEqual(submit.pr_base(w10), {"base": "ticket-09-s", "parent": "ticket-09"})

    def test_merged_blocker_means_default_base(self):
        f = Fixture({9: [], 10: [9]})
        w9 = f.wt("ticket-09-s"); f.commit(w9)
        w10 = f.wt("ticket-10-x", base="ticket-09-s"); f.commit(w10)
        sh(f.repo, "merge", "-q", "--no-ff", "ticket-09-s", "-m", "m")
        self.assertEqual(submit.pr_base(w10)["base"], "main")

    def test_works_from_a_linked_worktree_and_a_branch_with_a_key(self):
        f = Fixture({9: [], 10: [9]})
        w9 = f.wt("PROJ-1-ticket-09-s"); f.commit(w9)
        w10 = f.wt("ticket-10-x", base="PROJ-1-ticket-09-s"); f.commit(w10)
        self.assertEqual(submit.pr_base(w10)["base"], "PROJ-1-ticket-09-s")


if __name__ == "__main__":
    unittest.main()
