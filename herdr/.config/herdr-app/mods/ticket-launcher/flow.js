// The side-effecting steps, with every external call injected so tests can run them on real git in a temp dir.
// run(cmd, args, opts) -> { code, stdout, stderr }.
import { validateName, spaceName, buildPrompt } from "./logic.js";

const trim = (r) => (r.stderr || r.stdout || "").trim().split("\n").pop().slice(0, 200);

export async function defaultBranch(run, repo) {
  const r = await run("git", ["-C", repo, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { timeout: 5000 });
  return r.code === 0 && r.stdout.trim().startsWith("origin/") ? r.stdout.trim().slice(7) : "main";
}

// Resolve what the user typed as a base to a ref git knows: prefer origin/<base>, else local <base>.
export async function resolveBase(run, repo, base) {
  if (!base || base.startsWith("-")) throw new Error("Invalid base branch");
  for (const ref of [`origin/${base}`, base]) {
    const r = await run("git", ["-C", repo, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { timeout: 5000 });
    if (r.code === 0) return ref;
  }
  throw new Error(`No branch "${base}" in this repo`);
}

// Creates the worktree with worktrunk (your path template and copy-ignored apply). Never reuses an existing branch.
export async function createWorktree(run, { repo, base, name }) {
  const bad = validateName(name);
  if (bad) throw new Error(bad);
  const ck = await run("git", ["check-ref-format", "--branch", name], { timeout: 5000 });
  if (ck.code !== 0) throw new Error(`"${name}" is not a valid branch name`);
  const exists = await run("git", ["-C", repo, "show-ref", "--verify", "--quiet", `refs/heads/${name}`], { timeout: 5000 });
  if (exists.code === 0) throw new Error(`Branch ${name} already exists. Pick another name, or open its existing worktree.`);
  await run("git", ["-C", repo, "fetch", "origin", "--quiet"], { timeout: 60000 }); // best effort: offline is fine
  const ref = await resolveBase(run, repo, base);
  const w = await run("wt", ["-C", repo, "switch", "--no-cd", "--create", name, "--base", ref], { timeout: 180000 });
  if (w.code !== 0) throw new Error(`wt switch failed: ${trim(w)}`);
  const list = await run("git", ["-C", repo, "worktree", "list", "--porcelain"], { timeout: 10000 });
  let cur = null;
  for (const line of list.stdout.split("\n")) {
    if (line.startsWith("worktree ")) cur = line.slice(9);
    else if (line === `branch refs/heads/${name}`) return cur;
  }
  throw new Error("wt finished but no worktree has that branch");
}

// Worktree, then a Herdr space with the agent running there. newSpace(args) -> result or null.
export async function startTicket({ run, newSpace, repo, repoName, base, name }) {
  const path = await createWorktree(run, { repo, base, name });
  const made = await newSpace({ name: spaceName(repoName, name), folder: path, argv: ["claude"], task: buildPrompt(name) });
  if (!made) throw new Error(`Worktree created at ${path}, but Herdr could not open a space for it`);
  return path;
}
