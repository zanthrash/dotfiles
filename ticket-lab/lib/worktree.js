// Git/wt steps for making worktrees. Every external call is injected as run(cmd, args, opts) -> { code, stdout, stderr },
// so tests run them on real git in a temp dir. Used by bin/new-worktree (and so by the Herdr mod and /ticket fan-out).

const trim = (r) => (r.stderr || r.stdout || "").trim().split("\n").pop().slice(0, 200);
const git = (run, repo, args, timeout = 10000) => run("git", ["-C", repo, ...args], { timeout });

export class WorktreeError extends Error {
  constructor(message, code, extra = {}) { super(message); this.code = code; Object.assign(this, extra); }
}

export async function defaultBranch(run, repo) {
  const r = await git(run, repo, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], 5000);
  return r.code === 0 && r.stdout.trim().startsWith("origin/") ? r.stdout.trim().slice(7) : "main";
}

// Worktrees of a repo: [{ path, branch|null, primary }]. The first entry git lists is the primary checkout.
export async function listWorktrees(run, repo) {
  const r = await git(run, repo, ["worktree", "list", "--porcelain"]);
  const out = [];
  let cur = null;
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("worktree ")) { cur = { path: line.slice(9), branch: null, primary: out.length === 0 }; out.push(cur); }
    else if (cur && line.startsWith("branch refs/heads/")) cur.branch = line.slice(18);
  }
  return out;
}

// Branch choices for the base picker. One row per branch name; `ref` is the exact ref to branch from.
// Rule for a name that exists both locally and on origin: use the local branch if it contains origin's tip
// (local is equal or ahead, so nothing is lost), otherwise origin/<name>.
// `worktree` is set only for branches checked out in a linked (non-primary) worktree: information, never a block.
export async function listBranches(run, repo) {
  const fmt = async (pattern) => {
    const r = await git(run, repo, ["for-each-ref", "--format=%(refname:short)", pattern]);
    return r.stdout.split("\n").filter(Boolean);
  };
  const local = await fmt("refs/heads");
  const remote = (await fmt("refs/remotes/origin")).map((n) => n.replace(/^origin\//, "")).filter((n) => n !== "HEAD" && n !== "origin");
  const wts = await listWorktrees(run, repo);
  const wtOf = (name) => wts.find((w) => !w.primary && w.branch === name)?.path ?? null;
  const rows = [];
  for (const name of new Set([...local, ...remote])) {
    const inLocal = local.includes(name), inRemote = remote.includes(name);
    let ref = name, kind = "local";
    if (inLocal && inRemote) {
      kind = "both";
      const anc = await git(run, repo, ["merge-base", "--is-ancestor", `origin/${name}`, name], 5000);
      ref = anc.code === 0 ? name : `origin/${name}`;
    } else if (inRemote) { kind = "remote"; ref = `origin/${name}`; }
    rows.push({ name, ref, kind, worktree: wtOf(name) });
  }
  return { default: await defaultBranch(run, repo), branches: rows };
}

// The base must be an exact ref git knows. No guessing between local and origin: the caller chose it.
export async function verifyBase(run, repo, ref) {
  if (!ref || ref.startsWith("-")) throw new WorktreeError("Invalid base ref", "bad-base");
  const r = await git(run, repo, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], 5000);
  if (r.code !== 0) throw new WorktreeError(`No such ref "${ref}" in this repo`, "bad-base");
  return ref;
}

// Name must be a valid branch name. No ticket key needed.
export async function validateBranchName(run, name) {
  if (!name) return "Type a name, e.g. PROJ-123-add-export or ticket-10-stock-vocab";
  if (name.length > 100) return "Too long (100 characters at most)";
  if (name.startsWith("-")) return "Cannot start with -";
  const ck = await run("git", ["check-ref-format", "--branch", name], { timeout: 5000 });
  return ck.code === 0 ? null : `"${name}" is not a valid branch name`;
}

// Creates the worktree with worktrunk (the user's path template and copy-ignored apply). Never reuses an existing branch:
// on a name collision it throws code "branch-exists" with the existing worktree path (if any) so the caller can offer to open it.
export async function createWorktree(run, { repo, base, name }) {
  const bad = await validateBranchName(run, name);
  if (bad) throw new WorktreeError(bad, "bad-name");
  const exists = await git(run, repo, ["show-ref", "--verify", "--quiet", `refs/heads/${name}`], 5000);
  if (exists.code === 0) {
    const wt = (await listWorktrees(run, repo)).find((w) => w.branch === name);
    throw new WorktreeError(`Branch ${name} already exists.`, "branch-exists", { path: wt?.path ?? null });
  }
  await git(run, repo, ["fetch", "origin", "--quiet"], 60000); // best effort: offline is fine
  await verifyBase(run, repo, base);
  const w = await run("wt", ["-C", repo, "switch", "--no-cd", "--create", name, "--base", base], { timeout: 180000 });
  if (w.code !== 0) throw new WorktreeError(`wt switch failed: ${trim(w)}`, "wt-failed");
  const wt = (await listWorktrees(run, repo)).find((x) => x.branch === name);
  if (!wt) throw new WorktreeError("wt finished but no worktree has that branch", "wt-failed");
  return wt.path;
}
