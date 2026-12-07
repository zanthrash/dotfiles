import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorktree, startTicket, resolveBase, defaultBranch } from "../flow.js";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const run = (cmd, args, opts = {}) => new Promise((res) =>
  execFile(cmd, args, { env, timeout: opts.timeout ?? 60000 }, (e, stdout, stderr) => res({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })));

async function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "tl-")));
  const repo = join(root, "myrepo");
  mkdirSync(repo);
  await run("git", ["-C", repo, "init", "-q", "-b", "main"]);
  await run("git", ["-C", repo, "commit", "-q", "--allow-empty", "-m", "init"]);
  return { root, repo };
}

test("defaultBranch falls back to main without a remote", async () => {
  const { repo } = await fixture();
  assert.equal(await defaultBranch(run, repo), "main");
});

test("resolveBase finds a local branch and rejects a missing or option-like one", async () => {
  const { repo } = await fixture();
  assert.equal(await resolveBase(run, repo, "main"), "main");
  await assert.rejects(resolveBase(run, repo, "nope"), /No branch/);
  await assert.rejects(resolveBase(run, repo, "--upload-pack=x"), /Invalid/);
});

test("createWorktree makes a real worktree on a new branch", async () => {
  const { repo } = await fixture();
  const path = await createWorktree(run, { repo, base: "main", name: "PROJ-1-first" });
  assert.ok(existsSync(path));
  assert.match(path, /PROJ-1-first$/);
  const b = await run("git", ["-C", path, "rev-parse", "--abbrev-ref", "HEAD"]);
  assert.equal(b.stdout.trim(), "PROJ-1-first");
});

test("createWorktree refuses a duplicate branch and bad names, creating nothing", async () => {
  const { repo } = await fixture();
  await createWorktree(run, { repo, base: "main", name: "PROJ-2-dup" });
  await assert.rejects(createWorktree(run, { repo, base: "main", name: "PROJ-2-dup" }), /already exists/);
  await assert.rejects(createWorktree(run, { repo, base: "main", name: "not-a-ticket" }), /ticket key/);
  const list = await run("git", ["-C", repo, "worktree", "list"]);
  assert.equal(list.stdout.trim().split("\n").length, 2);
});

test("startTicket opens a space in the worktree with the plan-first prompt", async () => {
  const { repo } = await fixture();
  let seen;
  const path = await startTicket({ run, newSpace: async (a) => (seen = a, { space: "s1" }), repo, repoName: "myrepo", base: "main", name: "PROJ-3-x" });
  assert.equal(seen.name, "myrepo · PROJ-3");
  assert.equal(seen.folder, path);
  assert.deepEqual(seen.argv, ["claude"]);
  assert.match(seen.task, /wait for my approval/);
});

test("startTicket reports when Herdr cannot open the space, and says where the worktree is", async () => {
  const { repo } = await fixture();
  await assert.rejects(startTicket({ run, newSpace: async () => null, repo, repoName: "myrepo", base: "main", name: "PROJ-4-y" }), /Worktree created at .*PROJ-4-y/);
});
