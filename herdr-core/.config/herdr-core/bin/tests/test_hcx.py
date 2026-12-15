"""Tests for hcx. Every external tool is a FAKE placed first on PATH in a temp dir.

Nothing here starts an agent, calls the real hc/wt/herdr-app, or touches ~/.config or
the real TMPDIR: HOME, TMPDIR and PATH all point into a tempfile.TemporaryDirectory.
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
HCX = os.path.join(os.path.dirname(HERE), "hcx")
FAKE = os.path.join(HERE, "fake_tool.py")
OLD = "2020-01-01T00:00:00"
SPACE = "sp8206c15e7722134701ba431b83519f0d"   # shaped like real herdr ids
TAB = "tbc4ad4c68151f4c2719eed718e2987ae8"


class Base(unittest.TestCase):
    def setUp(self):
        self._td = tempfile.TemporaryDirectory()
        self.addCleanup(self._td.cleanup)
        self.root = os.path.realpath(self._td.name)
        self.fdir = os.path.join(self.root, "fake")
        self.bin = os.path.join(self.root, "fakebin")
        self.repo = os.path.join(self.root, "repo")
        for d in (self.fdir, self.bin, self.repo, os.path.join(self.root, "home"), os.path.join(self.root, "tmp")):
            os.makedirs(d, exist_ok=True)
        for name in ("hc", "wt", "herdr-app"):
            dst = os.path.join(self.bin, name)
            shutil.copy(FAKE, dst)
            os.chmod(dst, 0o755)
        gitdir = os.path.dirname(shutil.which("git"))
        self.env = {
            "PATH": os.pathsep.join([self.bin, gitdir]),
            "HOME": os.path.join(self.root, "home"), "TMPDIR": os.path.join(self.root, "tmp"),
            "GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com",
            "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com",
            "GIT_AUTHOR_DATE": OLD, "GIT_COMMITTER_DATE": OLD,
            "FAKE_DIR": self.fdir, "HC_TERMINAL_ID": "t1", "PYTHONDONTWRITEBYTECODE": "1",
        }
        self.git("init", "-q", "-b", "main")
        self.git("commit", "-q", "--allow-empty", "-m", "init")
        self.common = os.path.join(self.repo, ".git")
        self.terms([{"address": "t1", "name": None, "state": "live", "labels": {},
                     "status": {"state": "working", "msg": ""}, "status_ms": 0}])

    # -- helpers
    def git(self, *a, cwd=None):
        return subprocess.run(["git", "-C", cwd or self.repo, *a], env=self.env, check=True,
                              capture_output=True, text=True).stdout

    def terms(self, ts=None):
        p = os.path.join(self.fdir, "terminals.json")
        if ts is None:
            with open(p) as f:
                return json.load(f)
        with open(p, "w") as f:
            json.dump(ts, f)

    def add_term(self, name, status="working", labels=None, state="live", **kw):
        ts = self.terms()
        ts.append({"address": f"t{200 + len(ts)}", "name": name, "state": state, "labels": labels or {},
                   "status": {"state": status, "msg": ""}, "status_ms": 1000, **kw})
        self.terms(ts)

    def set_status(self, name, status, status_ms=1000):
        ts = self.terms()
        for t in ts:
            if t["name"] == name:
                t["status"]["state"] = status
                t["status_ms"] = status_ms
        self.terms(ts)

    def log(self):
        try:
            with open(os.path.join(self.fdir, "log.jsonl")) as f:
                return [json.loads(line) for line in f]
        except FileNotFoundError:
            return []

    def calls(self, tool, sub=None):
        return [c["argv"] for c in self.log() if c["tool"] == tool and (sub is None or c["argv"][0] == sub)]

    def hcx(self, *args, env=None, check=None):
        e = dict(self.env, **(env or {}))
        p = subprocess.run([sys.executable, "-I", HCX, *args], env=e, capture_output=True, text=True, cwd=self.root)
        if check is not None:
            self.assertEqual(p.returncode, check, p.stdout + p.stderr)
        return p

    def start(self, slug="s1", branch="feat/s1", mode="normal", task="do it", **kw):
        args = ["start", "--repo", self.repo, f"--slug={slug}", f"--branch={branch}", "--mode", mode,
                f"--task={task}", "--gates", kw.pop("gates", "make test")]
        for k, v in kw.items():
            args.append(f"--{k.replace('_', '-')}={v}")
        return self.hcx(*args)

    def config(self, text):
        with open(os.path.join(self.repo, ".herdr-coordinator.toml"), "w") as f:
            f.write(text)

    def state_dir(self, lst="default"):
        return os.path.join(self.common, "herdr-coordinator", lst)

    def task(self, slug="s1"):
        with open(os.path.join(self.state_dir(), slug + ".json")) as f:
            return json.load(f)

    def write_task(self, slug, **upd):
        t = self.task(slug)
        t.update(upd)
        with open(os.path.join(self.state_dir(), slug + ".json"), "w") as f:
            json.dump(t, f)

    def tree(self):
        out = []
        for d, _, fs in os.walk(self.common):
            out += [os.path.join(d, f) + ":" + str(os.path.getmtime(os.path.join(d, f))) for f in fs]
        return sorted(out)


class StartTests(Base):
    def test_start_happy_path(self):
        p = self.start()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual([c[0] for c in self.calls("wt")], ["-C"])
        sp = self.calls("herdr-app")[0]
        wtpath = sp[sp.index("--folder") + 1]
        self.assertTrue(os.path.isdir(wtpath))
        self.assertEqual(sp[:3], ["do", "space.new", "--name"])
        run = self.calls("hc", "run")[0]
        self.assertEqual(run[run.index("--cwd") + 1], wtpath)
        for flag in ("--bg", "--json", "--outlive-parent"):
            self.assertIn(flag, run)
        labels = {x.split("=", 1)[0]: x.split("=", 1)[1] for x in run if x.startswith("herdr.")}
        self.assertEqual(labels, {"herdr.role": "worker", "herdr.task": "s1", "herdr.mode": "normal",
                                  "herdr.round": "0", "herdr.coordinator": "t1", "herdr.space": SPACE,
                                  "herdr.tab": TAB})
        self.assertEqual(run[-2], "implementer")
        self.assertIn("Coordinator: t1. MODE: normal.", run[-1])
        self.assertIn("GATES: make test", run[-1])
        self.assertIn("COMMITS: authorised", run[-1])
        t = self.task()
        self.assertEqual((t["state"], t["round"], t["wtpath"], t["space"]), ("started", 0, wtpath, SPACE))
        self.assertEqual([h["to"] for h in t["history"]], ["planned", "started"])
        with open(os.path.join(self.common, "info", "exclude")) as f:
            self.assertIn(".herdr-review/", f.read().splitlines())

    def test_state_dir_has_no_temp_files(self):
        self.start()
        self.hcx("report-state", "s1", "ready-for-review", "--repo", self.repo, check=0)
        left = [n for n in os.listdir(self.state_dir()) if n not in ("s1.json", ".lock")]
        self.assertEqual(left, [])

    def test_auto_uses_implementer_auto(self):
        self.start(mode="auto")
        self.assertEqual(self.calls("hc", "run")[0][-2], "implementer-auto")

    def test_opus_flag_uses_implementer_opus(self):
        p = self.hcx("start", "--repo", self.repo, "--slug=s1", "--branch=feat/s1", "--mode", "strict",
                     "--task=do it", "--gates", "make test", "--opus")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(self.calls("hc", "run")[0][-2], "implementer-opus")

    def test_opus_flag_refused_in_auto_mode(self):
        p = self.hcx("start", "--repo", self.repo, "--slug=s1", "--branch=feat/s1", "--mode", "auto",
                     "--task=do it", "--gates", "make test", "--opus")
        self.assertEqual(p.returncode, 1)
        self.assertIn("no auto variant", p.stderr)
        self.assertEqual(self.calls("hc", "run"), [])

    def test_untrusted_text_is_one_argv_element(self):
        evil = '\'; touch PWNED; $(touch PWNED2) "x'
        p = self.start(task=evil, scope=evil)
        self.assertEqual(p.returncode, 0, p.stderr)
        msg = self.calls("hc", "run")[0][-1]
        self.assertIn("TASK: " + evil, msg)
        for d in (self.root, self.repo, self.fdir):
            self.assertFalse(os.path.exists(os.path.join(d, "PWNED")))
            self.assertFalse(os.path.exists(os.path.join(d, "PWNED2")))
        self.assertFalse(any("PWNED" in n for n in os.listdir(self.root)))

    def test_cap_refused_counts_only_my_live_workers(self):
        for i in range(4):
            self.add_term(f"w-x{i}", labels={"herdr.role": "worker", "herdr.coordinator": "t1"})
        self.add_term("w-other", labels={"herdr.role": "worker", "herdr.coordinator": "t9"})
        self.add_term("r-x0", labels={"herdr.role": "reviewer", "herdr.coordinator": "t1"})
        p = self.start()
        self.assertEqual(p.returncode, 1)
        self.assertIn("REFUSED", p.stderr)
        self.assertEqual(self.calls("wt") + self.calls("herdr-app") + self.calls("hc", "run"), [])
        self.assertFalse(os.path.exists(self.state_dir()))

    def test_cap_allows_when_under_and_config_changes_it(self):
        for i in range(3):
            self.add_term(f"w-x{i}", labels={"herdr.role": "worker", "herdr.coordinator": "t1"})
        self.assertEqual(self.start().returncode, 0)
        self.config("max_workers = 2\n")
        p = self.start(slug="s2", branch="feat/s2")
        self.assertEqual(p.returncode, 1)
        self.assertIn("max_workers=2", p.stderr)

    def test_bad_names_refused_before_any_tool_runs(self):
        for slug, branch in [("a..b", "feat/ok"), ("ok", "-x"), ("ok", "@{-1}"), ("ok", "foo bar"),
                             ("ok", "a.lock"), ("-lead", "feat/ok"), ("ok", "feat//x"), ("a b", "feat/ok")]:
            p = self.start(slug=slug, branch=branch)
            self.assertEqual(p.returncode, 1, (slug, branch))
            self.assertIn("REFUSED", p.stderr)
        self.assertEqual(self.log(), [])

    def test_gates_and_mode_required_or_from_config(self):
        a = ["start", "--repo", self.repo, "--slug", "s1", "--branch", "feat/s1", "--task", "t"]
        p = self.hcx(*a, "--gates", "g")
        self.assertEqual(p.returncode, 1)
        self.assertIn("no mode", p.stderr)
        p = self.hcx(*a, "--mode", "normal")
        self.assertEqual(p.returncode, 1)
        self.assertIn("no GATES", p.stderr)
        self.config('default_mode = "strict"\ngates = "pytest -q"\nbase_branch = "main"\n'
                    'conventions = ["CLAUDE.md"]\n')
        self.hcx(*a, check=0)
        run = self.calls("hc", "run")[0]
        self.assertIn("MODE: strict", run[-1])
        self.assertIn("GATES: pytest -q", run[-1])
        self.assertIn("Conventions: CLAUDE.md", run[-1])
        self.assertIn("--base", self.calls("wt")[0])

    def test_first_message_not_sent_is_reported(self):
        p = self.hcx(
            "start", "--repo", self.repo, "--slug", "s1", "--branch", "feat/s1", "--mode", "normal",
            "--task", "t", "--gates", "g", env={"FAKE_FIRST_SENT": "false"})
        self.assertEqual(p.returncode, 2)
        self.assertIn("first_message.sent is False", p.stdout)
        self.assertIn("hc read w-s1", p.stdout)
        self.assertEqual(self.task()["first_message_sent"], False)

    def test_hc_run_failure_records_failed_and_deletes_nothing(self):
        p = self.hcx("start", "--repo", self.repo, "--slug", "s1", "--branch", "feat/s1", "--mode", "normal",
                     "--task", "t", "--gates", "g", env={"FAKE_HC_RUN_FAIL": "1"})
        self.assertEqual(p.returncode, 1)
        self.assertIn("remain", p.stderr)
        self.assertEqual(self.task()["state"], "failed")
        self.assertTrue(os.path.isdir(self.task()["wtpath"]))

    def closes(self):
        return [c for c in self.calls("herdr-app") if c[:2] == ["do", "pane.close"]]

    FAST = {"HCX_SHELL_POLL_TIMEOUT": "2", "HCX_SHELL_POLL_INTERVAL": "0.01"}

    def start_env(self, **env):
        return self.hcx("start", "--repo", self.repo, "--slug", "s1", "--branch", "feat/s1", "--mode", "normal",
                        "--task", "t", "--gates", "g", env=dict(self.FAST, **env))

    def test_shell_pane_closed_after_worker_adopted(self):
        p = self.start_env()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertEqual(self.closes(), [["do", "pane.close", "--pane", "p:t50"]])
        self.assertNotIn("WARNING", p.stdout)

    def test_late_adoption_still_closes_shell(self):
        p = self.start_env(FAKE_ADOPT_AFTER="4")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertGreaterEqual(len(self.calls("herdr-app", "ls")), 5)
        self.assertEqual(self.closes(), [["do", "pane.close", "--pane", "p:t50"]])

    def test_worker_never_adopted_warns_and_closes_nothing(self):
        p = self.start_env(FAKE_ADOPT_AFTER="never", HCX_SHELL_POLL_TIMEOUT="0.2")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("WARNING: worker and shell terminal were not found together", p.stdout)
        self.assertEqual(self.closes(), [])
        self.assertEqual(self.task()["state"], "started")

    def test_pane_close_failure_warns_and_keeps_exit_code(self):
        p = self.start_env(FAKE_PANE_CLOSE_FAIL="1")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("WARNING: pane.close", p.stdout)
        p = self.hcx("start", "--repo", self.repo, "--slug", "s2", "--branch", "feat/s2", "--mode", "normal",
                     "--task", "t", "--gates", "g", env=dict(self.FAST, FAKE_PANE_CLOSE_FAIL="1", FAKE_FIRST_SENT="false"))
        self.assertEqual(p.returncode, 2)

    def test_only_the_space_new_terminal_is_closed(self):
        self.start_env()
        panes = [c[c.index("--pane") + 1] for c in self.closes()]
        self.assertEqual(panes, ["p:t50"])
        self.assertFalse(any("adopt:" in x for x in panes))

    def test_hc_run_failure_closes_nothing(self):
        p = self.start_env(FAKE_HC_RUN_FAIL="1")
        self.assertEqual(p.returncode, 1)
        self.assertEqual(self.closes() + self.calls("herdr-app", "ls"), [])
        self.assertEqual(self.task()["state"], "failed")

    def test_duplicate_slug_refused(self):
        self.start()
        self.terms([x for x in self.terms() if x["name"] != "w-s1"])   # so only the state file collides
        n = len(self.calls("wt"))
        p = self.start()
        self.assertEqual(p.returncode, 1)
        self.assertIn("task 's1' already exists", p.stderr)
        self.assertEqual(len(self.calls("wt")), n)

    def test_workers_and_reviewers_cannot_start_agents(self):
        for tpl in ("implementer", "implementer-auto", "implementer-opus", "reviewer", "reviewer-codex"):
            self.terms([{"address": "t1", "name": "me", "state": "live", "labels": {}, "template": tpl,
                         "status": {"state": "working", "msg": ""}, "status_ms": 0}])
            p = self.start()
            self.assertEqual(p.returncode, 1, tpl)
            self.assertIn("only the coordinator", p.stderr)
        self.terms([{"address": "t1", "name": "me", "state": "live", "labels": {"herdr.role": "worker"},
                     "status": {"state": "working", "msg": ""}, "status_ms": 0}])
        self.assertEqual(self.start().returncode, 1)
        self.assertEqual(self.calls("wt") + self.calls("hc", "run"), [])

    def test_no_coordinator_id_refused(self):
        env = dict(self.env)
        del env["HC_TERMINAL_ID"]
        p = subprocess.run([sys.executable, "-I", HCX, "start", "--repo", self.repo, "--slug", "s", "--branch",
                            "feat/s", "--mode", "normal", "--task", "t", "--gates", "g"], env=env,
                           capture_output=True, text=True)
        self.assertEqual(p.returncode, 1)
        self.assertIn("HC_TERMINAL_ID", p.stderr)

    def test_dry_run_prints_commands_and_changes_nothing(self):
        before = self.tree()
        p = self.hcx("start", "--repo", self.repo, "--slug", "s1", "--branch", "feat/s1", "--mode", "auto",
                     "--task", "it's a task", "--gates", "g", "--dry-run")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("+ wt -C", p.stdout)
        self.assertIn("+ herdr-app do space.new", p.stdout)
        self.assertIn("+ hc run --bg --json --name w-s1", p.stdout)
        self.assertIn("implementer-auto", p.stdout)
        self.assertIn("herdr.role=worker", p.stdout)
        self.assertRegex(p.stdout, r"(?m)^# .*pane\.close")
        self.assertEqual(self.calls("wt") + self.calls("herdr-app") + self.calls("hc", "run"), [])
        self.assertEqual(self.tree(), before)
        self.assertFalse(os.path.exists(self.state_dir()))

    def test_dry_run_still_shows_guard_refusal_and_exits_nonzero(self):
        self.terms([{"address": "t1", "name": "me", "state": "live", "labels": {}, "template": "implementer",
                     "status": {"state": "working", "msg": ""}, "status_ms": 0}])
        p = self.hcx("start", "--repo", self.repo, "--slug", "s1", "--branch", "feat/s1", "--mode", "normal",
                     "--task", "t", "--gates", "g", "--dry-run")
        self.assertEqual(p.returncode, 1)
        self.assertIn("REFUSED", p.stdout)
        self.assertIn("+ hc run", p.stdout)
        self.assertEqual(self.calls("wt") + self.calls("hc", "run"), [])


class ConfigTests(Base):
    def test_bad_config_refused(self):
        for text in ('max_workers = "four"\n', 'reviewer = "other"\n', 'default_mode = "yolo"\n',
                     'conventions = "CLAUDE.md"\n', "not toml ["):
            self.config(text)
            p = self.start()
            self.assertEqual(p.returncode, 1, text)
            self.assertIn("hcx:", p.stderr)
        self.assertEqual(self.log(), [])

    def test_unknown_key_warns_but_runs(self):
        self.config("bogus = 1\n")
        p = self.start()
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("unknown key", p.stderr)

    def test_example_config_parses(self):
        import tomllib
        with open(os.path.join(os.path.dirname(HCX), "..", "hcx.example.toml")) as f:
            example_text = f.read()
        data = tomllib.loads(example_text)
        self.assertIn("max_workers", data)
        self.config(example_text)
        self.assertEqual(self.start().returncode, 0)


class ReviewTests(Base):
    def ready(self):
        self.start()
        self.hcx("report-state", "s1", "ready-for-review", "--repo", self.repo, check=0)

    def test_review_starts_reviewer_and_bumps_round(self):
        self.ready()
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 0, p.stderr)
        run = [c for c in self.calls("hc", "run") if "r-s1" in c][0]
        labels = {x.split("=")[0]: x.split("=")[1] for x in run if x.startswith("herdr.")}
        self.assertEqual(labels["herdr.role"], "reviewer")
        self.assertEqual(labels["herdr.round"], "1")
        self.assertEqual(run[-2], "reviewer")
        self.assertIn(os.path.join(".herdr-review", "round-1.md"), run[-1])
        self.assertIn(["label", "w-s1", "herdr.round=1"], self.calls("hc", "label"))
        t = self.task()
        self.assertEqual((t["round"], t["state"]), (1, "reviewing"))
        self.assertTrue(os.path.isdir(os.path.join(t["wtpath"], ".herdr-review")))
        w = [x for x in self.terms() if x["name"] == "w-s1"][0]
        self.assertEqual(w["labels"]["herdr.round"], "1")

    def test_later_rounds_message_live_reviewer_then_cap_at_three(self):
        self.ready()
        for n in (1, 2, 3):
            self.hcx("review", "s1", "--repo", self.repo, check=0)
            self.assertEqual(self.task()["round"], n)
        sends = self.calls("hc", "send")
        self.assertEqual(len(sends), 2)
        self.assertEqual(sends[0][1], "r-s1")
        self.assertIn("Round 2", sends[0][2])
        self.assertEqual(len([c for c in self.calls("hc", "run") if "r-s1" in c]), 1)
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("exceeds max 3", p.stderr)
        self.assertEqual(self.task()["round"], 3)

    def test_reviewer_codex_needs_codex_on_path(self):
        if shutil.which("codex", path=self.env["PATH"]):
            self.skipTest("codex is on the minimal test PATH")
        self.config('reviewer = "reviewer-codex"\n')
        self.ready()
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("codex is not on PATH", p.stderr)
        fake = os.path.join(self.bin, "codex")
        open(fake, "w").close()
        os.chmod(fake, 0o755)
        self.hcx("review", "s1", "--repo", self.repo, check=0)
        self.assertEqual([c for c in self.calls("hc", "run") if "r-s1" in c][0][-2], "reviewer-codex")

    def test_review_refuses_when_worktree_is_gone(self):
        self.ready()
        shutil.rmtree(self.task()["wtpath"])
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("no longer exists", p.stderr)
        self.assertFalse(os.path.exists(self.task()["wtpath"]))
        self.assertEqual([c for c in self.calls("hc", "run") if "r-s1" in c], [])

    def test_finished_reviewer_terminal_is_not_touched(self):
        self.ready()
        mine = {"herdr.role": "reviewer", "herdr.coordinator": "t1", "herdr.task": "s1"}
        self.add_term("r-s1", state="exited", labels=mine)
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("hc rm r-s1", p.stderr)

    def test_review_refused_for_worker_caller_and_dry_run_changes_nothing(self):
        self.ready()
        before = self.tree()
        p = self.hcx("review", "s1", "--repo", self.repo, "--dry-run")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("+ hc run --bg --json --name r-s1", p.stdout)
        self.assertEqual(self.tree(), before)
        self.assertEqual(self.task()["round"], 0)
        self.terms([{"address": "t1", "name": "me", "state": "live", "labels": {}, "template": "reviewer",
                     "status": {"state": "working", "msg": ""}, "status_ms": 0}])
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("only the coordinator", p.stderr)


class RobustnessTests(Base):
    def test_concurrent_starts_respect_cap(self):
        import concurrent.futures as cf
        self.config("max_workers = 1\n")
        env = dict(self.env)

        def go(i):
            return subprocess.run([sys.executable, "-I", HCX, "start", "--repo", self.repo, f"--slug=c{i}",
                                   f"--branch=feat/c{i}", "--mode", "normal", "--task", "t", "--gates", "g"],
                                  env=env, capture_output=True, text=True).returncode
        with cf.ThreadPoolExecutor(3) as ex:
            codes = sorted(ex.map(go, range(3)))
        self.assertEqual(codes, [0, 1, 1])
        workers = [t for t in self.terms() if t["labels"].get("herdr.role") == "worker"]
        self.assertEqual(len(workers), 1)

    def test_corrupt_and_wrong_shape_state_files(self):
        self.start()
        d = self.state_dir()
        for name, text in (("bad.json", "{not json"), ("arr.json", "[]"), ("partial.json", '{"slug": "partial"}'),
                           ("wrongslug.json", json.dumps(dict(self.task(), slug="other")))):
            with open(os.path.join(d, name), "w") as f:
                f.write(text)
        p = self.hcx("status", "--repo", self.repo, "--json", check=0)
        rows = {r["slug"]: r for r in json.loads(p.stdout)}
        self.assertEqual(set(rows), {"s1", "bad", "arr", "partial", "wrongslug"})
        for n in ("bad", "arr", "partial", "wrongslug"):
            self.assertEqual(rows[n]["flags"], ["corrupt-state"], n)
        self.assertNotIn("corrupt-state", rows["s1"]["flags"])
        self.assertIn("SLUG", self.hcx("status", "--repo", self.repo, check=0).stdout)
        led = self.hcx("ledger", "--repo", self.repo, "--dry-run", check=0).stdout
        self.assertIn("Unreadable state files", led)
        self.assertIn("| s1 | feat/s1 |", led)
        for cmd in (["report-state", "partial", "done"], ["report-state", "arr", "done"], ["review", "partial"]):
            p = self.hcx(*cmd, "--repo", self.repo)
            self.assertEqual(p.returncode, 1, cmd)
            self.assertNotIn("Traceback", p.stderr)

    def test_review_will_not_touch_a_foreign_terminal(self):
        self.start()
        self.hcx("report-state", "s1", "ready-for-review", "--repo", self.repo, check=0)
        self.add_term("r-s1", labels={"herdr.role": "reviewer", "herdr.coordinator": "someone-else",
                                      "herdr.task": "s1"})
        p = self.hcx("review", "s1", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("not this task's reviewer", p.stderr)
        self.assertEqual(self.calls("hc", "send") + self.calls("hc", "label"), [])
        self.assertEqual(self.task()["round"], 0)

    def test_review_failure_rolls_the_round_back(self):
        self.start()
        self.hcx("report-state", "s1", "ready-for-review", "--repo", self.repo, check=0)
        p = self.hcx("review", "s1", "--repo", self.repo, env={"FAKE_LABEL_FAIL": "1"})
        self.assertEqual(p.returncode, 1)
        t = self.task()
        self.assertEqual((t["round"], t["state"]), (0, "ready-for-review"))
        self.assertIn("failed to start", t["last"])

    def test_missing_terminal_error_on_stderr_means_not_found(self):
        # real hc: rc=3, stdout empty, error JSON on stderr. The old stdout-only parse called this "hc unavailable".
        p = subprocess.run(["hc", "get", "w-nonexistent-xyz"], env=self.env, capture_output=True, text=True)
        self.assertEqual((p.returncode, p.stdout), (3, ""))
        self.assertIn("not_found", p.stderr)
        self.start()   # collision check and review's reviewer lookup both hit the missing-name path
        self.hcx("report-state", "s1", "ready-for-review", "--repo", self.repo, check=0)
        self.hcx("review", "s1", "--repo", self.repo, check=0)
        dry = self.hcx("start", "--repo", self.repo, "--slug", "n2", "--branch", "feat/n2", "--mode", "normal",
                       "--task", "t", "--gates", "g", "--dry-run")
        self.assertEqual(dry.returncode, 0, dry.stderr)
        self.assertNotIn("unavailable", dry.stderr + dry.stdout)

    def test_hc_outage_is_not_reported_as_gone(self):
        self.start()
        p = self.hcx("status", "--repo", self.repo, "--json", env={"FAKE_HC_DOWN": "1"}, check=0)
        flags = json.loads(p.stdout)[0]["flags"]
        self.assertIn("hc-unavailable", flags)
        self.assertNotIn("gone", flags)

    def test_unsafe_config_values_refused(self):
        for text in ("max_workers = 0\n", "max_workers = -1\n", "stuck_seconds = -1\n",
                     'base_branch = "--upload-pack=x"\n', 'base_branch = "a b"\n'):
            self.config(text)
            p = self.start()
            self.assertEqual(p.returncode, 1, text)
        self.assertEqual(self.log(), [])

    def test_config_read_from_main_checkout_only(self):
        self.start()
        wt = self.task()["wtpath"]
        with open(os.path.join(wt, ".herdr-coordinator.toml"), "w") as f:
            f.write("stuck_seconds = 1\nmax_workers = 99\n")
        cfg = subprocess.run([sys.executable, "-I", "-c",
                              "import importlib.machinery as m,sys;mod=m.SourceFileLoader('h',sys.argv[1]).load_module();"
                              "print(mod.Repo(sys.argv[2]).config()['max_workers'])", HCX, wt],
                             env=self.env, capture_output=True, text=True)
        self.assertEqual(cfg.stdout.strip(), "4", cfg.stderr)


class StatusTests(Base):
    def flags(self, slug="s1"):
        p = self.hcx("status", "--repo", self.repo, "--json", check=0)
        row = [r for r in json.loads(p.stdout) if r["slug"] == slug][0]
        return row["flags"], row

    def test_healthy_worker_has_no_flags(self):
        self.start()
        self.set_status("w-s1", "working", status_ms=int(time.time() * 1000))
        self.write_task("s1", updated=int(time.time()))
        flags, row = self.flags()
        self.assertEqual(flags, [])
        self.assertEqual(row["worker_status"], "working")
        self.assertEqual(row["diffstat"], "none")

    def test_gone(self):
        self.start()
        self.terms([t for t in self.terms() if t["name"] != "w-s1"])
        self.assertIn("gone", self.flags()[0])
        self.hcx("report-state", "s1", "done", "--repo", self.repo, check=0)
        self.assertEqual(self.flags()[0], [])

    def test_blocked(self):
        self.start()
        self.set_status("w-s1", "blocked", status_ms=int(time.time() * 1000))
        self.assertIn("blocked", self.flags()[0])

    def test_done_without_report(self):
        self.start()
        self.set_status("w-s1", "done", status_ms=int(time.time() * 1000))
        self.assertIn("done-no-report", self.flags()[0])
        # a recorded ready-for-review is the report
        self.hcx("report-state", "s1", "ready-for-review", "--repo", self.repo, check=0)
        self.assertNotIn("done-no-report", self.flags()[0])
        # so is a report file in .herdr-review
        self.hcx("report-state", "s1", "started", "--repo", self.repo, check=0)
        self.assertIn("done-no-report", self.flags()[0])
        wt = self.task()["wtpath"]
        os.makedirs(os.path.join(wt, ".herdr-review"))
        with open(os.path.join(wt, ".herdr-review", "report.md"), "w") as f:
            f.write("done\n")
        self.assertNotIn("done-no-report", self.flags()[0])

    def test_stuck_and_configurable_threshold(self):
        self.start()
        old = int(time.time()) - 5000
        self.write_task("s1", updated=old)
        self.set_status("w-s1", "working", status_ms=old * 1000)
        self.assertIn("stuck", self.flags()[0])
        self.config("stuck_seconds = 999999\n")
        self.assertNotIn("stuck", self.flags()[0])
        self.config("stuck_seconds = 60\n")
        self.assertIn("stuck", self.flags()[0])
        self.set_status("w-s1", "working", status_ms=int(time.time() * 1000))
        self.assertNotIn("stuck", self.flags()[0])

    def test_review_file_activity_counts_as_change(self):
        self.start()
        old = int(time.time()) - 5000
        self.write_task("s1", updated=old)
        self.set_status("w-s1", "working", status_ms=old * 1000)
        wt = self.task()["wtpath"]
        os.makedirs(os.path.join(wt, ".herdr-review"))
        with open(os.path.join(wt, ".herdr-review", "round-1.md"), "w") as f:
            f.write("VERDICT: CHANGES\n1. [high] x\n")
        flags, row = self.flags()
        self.assertNotIn("stuck", flags)
        self.assertEqual(row["verdict"], "CHANGES")
        self.assertIn("round-1.md", row["files"])

    def test_status_is_read_only_and_prints_table(self):
        self.start()
        before, muts = self.tree(), self.mutations()
        p = self.hcx("status", "--repo", self.repo, check=0)
        self.assertIn("SLUG", p.stdout.splitlines()[0])
        self.assertIn("s1", p.stdout)
        self.assertEqual(self.tree(), before)
        self.assertEqual(self.mutations(), muts)  # status ran hc get/ls only

    def mutations(self):
        return len([c for c in self.log() if c["tool"] != "hc" or c["argv"][0] in ("run", "send", "label")])

    def test_status_with_no_tasks_creates_nothing(self):
        before = self.tree()
        p = self.hcx("status", "--repo", self.repo, check=0)
        self.assertIn("no tasks", p.stdout)
        self.assertEqual(self.tree(), before)
        self.assertFalse(os.path.exists(os.path.join(self.common, "herdr-coordinator")))

    def test_reads_status_from_both_shapes(self):
        sys.path.insert(0, os.path.dirname(HCX))
        try:
            import importlib.machinery
            import importlib.util
            loader = importlib.machinery.SourceFileLoader("hcx_mod", HCX)
            spec = importlib.util.spec_from_loader("hcx_mod", loader)
            mod = importlib.util.module_from_spec(spec)
            loader.exec_module(mod)
        finally:
            sys.path.pop(0)
        self.assertEqual(mod.status_of({"status": {"state": "done", "msg": "m"}}), ("done", "m"))
        self.assertEqual(mod.status_of({"status": "blocked"}), ("blocked", ""))
        self.assertEqual(mod.status_of({}), ("unknown", ""))


class StateTests(Base):
    def test_report_state_records_history_and_rejects_bad_input(self):
        self.start()
        p = self.hcx("report-state", "s1", "changes", "--note", "round 1: 2 findings", "--repo", self.repo)
        self.assertEqual(p.returncode, 0, p.stderr)
        t = self.task()
        self.assertEqual((t["state"], t["last"]), ("changes", "round 1: 2 findings"))
        self.assertEqual(t["history"][-1]["from"], "started")
        self.assertEqual(self.hcx("report-state", "s1", "bogus", "--repo", self.repo).returncode, 1)
        self.assertEqual(self.hcx("report-state", "nope", "done", "--repo", self.repo).returncode, 1)
        self.assertEqual(self.task()["state"], "changes")
        before = self.tree()
        self.hcx("report-state", "s1", "done", "--repo", self.repo, "--dry-run", check=0)
        self.assertEqual(self.tree(), before)

    def test_ledger_rendered_from_state(self):
        self.start()
        self.start(slug="s2", branch="feat/s2")
        self.hcx("report-state", "s2", "done", "--note", "pipe | in note", "--repo", self.repo, check=0)
        p = self.hcx("ledger", "--repo", self.repo)
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertIn("Do not edit by hand", p.stdout)
        self.assertIn("| s1 | feat/s1 |", p.stdout)
        self.assertIn("pipe \\| in note", p.stdout)
        path = os.path.join(self.common, "herdr-coordinator", "default.md")
        with open(path) as f:
            self.assertEqual(f.read(), p.stdout)

    def test_ledger_dry_run_writes_nothing(self):
        self.start()
        self.hcx("ledger", "--repo", self.repo, "--dry-run", check=0)
        self.assertFalse(os.path.exists(os.path.join(self.common, "herdr-coordinator", "default.md")))

    def test_lists_are_separate(self):
        self.start()
        p = self.hcx("start", "--repo", self.repo, "--list", "other", "--slug", "o1", "--branch", "feat/o1",
                     "--mode", "normal", "--task", "t", "--gates", "g")
        self.assertEqual(p.returncode, 0, p.stderr)
        self.assertTrue(os.path.exists(os.path.join(self.state_dir("other"), "o1.json")))
        self.assertEqual(self.hcx("start", "--repo", self.repo, "--list", "../x", "--slug", "z",
                                  "--branch", "feat/z", "--mode", "normal", "--task", "t",
                                  "--gates", "g").returncode, 1)

    def test_terminal_name_collision_across_lists_refused_before_wt(self):
        self.start()
        n = len(self.calls("wt"))
        p = self.hcx("start", "--repo", self.repo, "--list", "other", "--slug", "s1", "--branch", "feat/o1",
                     "--mode", "normal", "--task", "t", "--gates", "g")
        self.assertEqual(p.returncode, 1)
        self.assertIn("w-s1 already exists", p.stderr)
        self.assertEqual(len(self.calls("wt")), n)
        self.assertFalse(os.path.exists(self.state_dir("other")))

    def test_ledger_will_not_overwrite_a_hand_kept_file(self):
        self.start()
        os.makedirs(os.path.join(self.common, "herdr-coordinator"), exist_ok=True)
        path = os.path.join(self.common, "herdr-coordinator", "default.md")
        with open(path, "w") as f:
            f.write("# my hand-kept ledger\n| s1 | started |\n")
        p = self.hcx("ledger", "--repo", self.repo)
        self.assertEqual(p.returncode, 1)
        self.assertIn("not generated by hcx", p.stderr)
        with open(path) as f:
            self.assertEqual(f.read(), "# my hand-kept ledger\n| s1 | started |\n")
        os.unlink(path)
        self.hcx("ledger", "--repo", self.repo, check=0)
        self.hcx("report-state", "s1", "done", "--repo", self.repo, check=0)
        self.hcx("ledger", "--repo", self.repo, check=0)   # its own earlier output may be rewritten
        with open(path) as f:
            self.assertIn("| s1 | feat/s1 |", f.read())

    def test_driver_never_pushes_kills_or_removes(self):
        self.start()
        self.hcx("review", "s1", "--repo", self.repo, check=0)
        self.hcx("status", "--repo", self.repo, check=0)
        subs = {c[0] for c in self.calls("hc")}
        self.assertFalse(subs & {"kill", "rm", "interrupt", "stop"}, subs)
        with open(HCX) as f:
            src = f.read()
        for word in ('"push"', '"kill"', '"rm"', "rmtree", "os.remove", "os.unlink(path"):
            self.assertNotIn(word, src)


if __name__ == "__main__":
    unittest.main()
