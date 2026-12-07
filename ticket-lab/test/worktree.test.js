import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createWorktree, listBranches, defaultBranch, verifyBase, validateBranchName } from "../lib/worktree.js";
import { openSpace } from "../lib/open.js";

const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
const run = (cmd, args, opts = {}) => new Promise((res) =>
  execFile(cmd, args, { env, timeout: opts.timeout ?? 60000 }, (e, stdout, stderr) => res({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, stdout, stderr })));
const git = (repo, ...a) => run("git", ["-C", repo, ...a]);

async function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "nw-")));
  const repo = join(root, "myrepo");
  mkdirSync(repo);
  await git(repo, "init", "-q", "-b", "main");
  await git(repo, "commit", "-q", "--allow-empty", "-m", "init");
  return { root, repo };
}

test("defaultBranch falls back to main without a remote", async () => {
  const { repo } = await fixture();
  assert.equal(await defaultBranch(run, repo), "main");
});

test("verifyBase accepts an exact ref and rejects a missing or option-like one", async () => {
  const { repo } = await fixture();
  assert.equal(await verifyBase(run, repo, "main"), "main");
  await assert.rejects(verifyBase(run, repo, "nope"), /No such ref/);
  await assert.rejects(verifyBase(run, repo, "--upload-pack=x"), /Invalid/);
});

test("names: any valid branch name, no ticket key needed", async () => {
  const { repo } = await fixture();
  for (const ok of ["scratch", "PROJ-1-x", "ticket-10-stock-vocab", "feat/thing"]) assert.equal(await validateBranchName(run, ok), null, ok);
  for (const bad of ["", "a b", "-x", "a..b", "x.lock", "x".repeat(101)]) assert.ok(await validateBranchName(run, bad), bad);
});

test("createWorktree makes a real worktree for a name with no ticket key", async () => {
  const { repo } = await fixture();
  const path = await createWorktree(run, { repo, base: "main", name: "scratch-idea" });
  assert.ok(existsSync(path));
  assert.equal((await git(path, "rev-parse", "--abbrev-ref", "HEAD")).stdout.trim(), "scratch-idea");
});

test("a name collision throws branch-exists with the existing worktree path", async () => {
  const { repo } = await fixture();
  const path = await createWorktree(run, { repo, base: "main", name: "dup" });
  await assert.rejects(createWorktree(run, { repo, base: "main", name: "dup" }), (e) => e.code === "branch-exists" && e.path === path);
  assert.equal((await git(repo, "worktree", "list")).stdout.trim().split("\n").length, 2);
});

test("listBranches: exact refs, primary worktree never marked, linked worktree marked", async () => {
  const { repo } = await fixture();
  const path = await createWorktree(run, { repo, base: "main", name: "feat-a" });
  const { default: def, branches } = await listBranches(run, repo);
  assert.equal(def, "main");
  const by = Object.fromEntries(branches.map((b) => [b.name, b]));
  assert.equal(by.main.worktree, null);      // checked out in the primary worktree: not a jump target
  assert.equal(by["feat-a"].worktree, path);
  assert.equal(by.main.ref, "main");
});

test("listBranches: local with unpushed commits wins over a stale origin; diverged picks origin", async () => {
  const { root, repo } = await fixture();
  const bare = join(root, "origin.git");
  await run("git", ["init", "-q", "--bare", "-b", "main", bare]);
  await git(repo, "remote", "add", "origin", bare);
  await git(repo, "push", "-q", "origin", "main");
  await git(repo, "checkout", "-q", "-b", "ahead"); await git(repo, "push", "-q", "origin", "ahead");
  await git(repo, "commit", "-q", "--allow-empty", "-m", "local only"); // ahead is now ahead of origin/ahead
  await git(repo, "checkout", "-q", "-b", "diverged", "main"); await git(repo, "commit", "-q", "--allow-empty", "-m", "x");
  await git(repo, "push", "-q", "origin", "diverged");
  await git(repo, "reset", "-q", "--hard", "HEAD~1"); await git(repo, "commit", "-q", "--allow-empty", "-m", "y");
  await git(repo, "checkout", "-q", "main");
  await git(repo, "fetch", "-q", "origin");
  await git(repo, "branch", "-q", "remote-only", "origin/ahead"); await git(repo, "branch", "-q", "-D", "remote-only");
  const by = Object.fromEntries((await listBranches(run, repo)).branches.map((b) => [b.name, b]));
  assert.equal(by.ahead.ref, "ahead");
  assert.equal(by.diverged.ref, "origin/diverged");
  assert.equal(by.main.kind, "both");
});

test("openSpace builds the right space.new call per mode, and reports Herdr failures", async () => {
  const seen = [];
  const ok = async (cmd, args) => (seen.push([cmd, JSON.parse(args[2])]), { code: 0, stdout: '{"space":"s1"}', stderr: "" });
  await openSpace(ok, { path: "/p", spaceName: "n", mode: "claude", prompt: "hi" });
  await openSpace(ok, { path: "/p", spaceName: "n", mode: "shell" });
  assert.deepEqual(seen[0][1], { name: "n", folder: "/p", argv: ["claude"], task: "hi" });
  assert.deepEqual(seen[1][1], { name: "n", folder: "/p" });
  assert.equal(await openSpace(ok, { path: "/p", spaceName: "n", mode: "none" }), null);
  await assert.rejects(openSpace(async () => ({ code: 1, stdout: "", stderr: "no app" }), { path: "/p", spaceName: "n", mode: "shell" }), /could not open a space/);
});

test("CLI: branches and create print JSON; failures exit non-zero with JSON error", async () => {
  const { repo } = await fixture();
  const cli = fileURLToPath(new URL("../bin/new-worktree", import.meta.url));
  const b = JSON.parse((await run("node", [cli, "branches", repo])).stdout);
  assert.equal(b.default, "main");
  const c = await run("node", [cli, "create", repo, "--base", "main", "--name", "via-cli"]);
  const out = JSON.parse(c.stdout);
  assert.equal(out.branch, "via-cli"); assert.equal(out.opened, false); assert.ok(existsSync(out.path));
  const dup = await run("node", [cli, "create", repo, "--base", "main", "--name", "via-cli"]);
  assert.notEqual(dup.code, 0);
  assert.equal(JSON.parse(dup.stdout).code, "branch-exists");
});
