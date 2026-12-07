// What the buttons do. Every action takes the PR and the account it came from.
import { exec, run, notify, appHome, pickFolder } from "herdr";
import { asAcct } from "./data.js";

const fail = (title, e) => notify({ title, body: String(e?.message ?? e).slice(0, 200), level: "error" });

export function openWeb(pr) {
  if (/^https:\/\//.test(String(pr.url))) exec("open", [pr.url]);
}

// Claude /pr-review in a throwaway checkout, in the "reviews" space (mods/pr-hub/pr-review does the work).
export async function review(pr, acct, repoPath) {
  const r = await exec("sh", [`${appHome()}/mods/pr-hub/pr-review`, repoPath, String(pr.number), acct.login], { timeout: 30000 });
  if (r.code !== 0) fail("Review failed", r.stderr || r.stdout || `exit ${r.code}`);
}

// Ask where to put a clone, clone it as this account, return the new path (or null).
export async function cloneRepo(repoFull, acct) {
  const parent = await pickFolder({ prompt: `Clone ${repoFull} into which folder?` });
  if (!parent) return null;
  const dest = `${parent.replace(/\/$/, "")}/${repoFull.split("/")[1]}`;
  notify({ title: "Cloning", body: `${repoFull} → ${dest}`, level: "info" });
  const r = await asAcct(acct, "gh", ["repo", "clone", repoFull, dest], { timeout: 600000 });
  if (r.code !== 0) { fail("Clone failed", r.stderr || r.stdout); return null; }
  return dest;
}

// The PR's branch as a normal worktree (worktrunk, like `work open`) in a new space. Same-repo PRs only.
export async function worktree(pr, acct, repoPath) {
  const branch = pr.headRefName;
  const ok = await exec("git", ["check-ref-format", "--branch", branch], { timeout: 5000 });
  if (pr.isCrossRepository || ok.code !== 0) return fail("Worktree", "Fork or unusual branch name: use Review or the browser");
  notify({ title: "Creating worktree", body: `${branch}: copying env files and node_modules can take a few minutes`, level: "info" });
  const f = await asAcct(acct, "git", ["-C", repoPath, "fetch", "origin", "--", branch], { timeout: 60000 });
  if (f.code !== 0) return fail("git fetch failed", f.stderr);
  const w = await asAcct(acct, "wt", ["-C", repoPath, "switch", "--no-cd", branch], { timeout: 600000 }); // no -y: repo hooks needing approval fail, not run
  if (w.code !== 0) return fail("wt switch failed", (w.stderr || w.stdout).trim().split("\n").pop());
  const l = await exec("git", ["-C", repoPath, "worktree", "list", "--porcelain"], { timeout: 10000 });
  let path = null, cur = null;
  for (const line of l.stdout.split("\n")) {
    if (line.startsWith("worktree ")) cur = line.slice(9);
    else if (line === `branch refs/heads/${branch}`) path = cur;
  }
  if (!path) return fail("Worktree", "wt finished but no worktree has that branch");
  run("space.new", { name: branch, folder: path });
}
