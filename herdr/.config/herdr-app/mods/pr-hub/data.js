// PR hub data: GitHub through the user's own `gh` sign-ins, read-only. Own code (not ranch's pr-panel).
import { exec, home } from "herdr";

// Edit here. login = the `gh auth` account; scope = search qualifier that limits repos ("" = everything that login sees);
// roots = folders where this account's repos are cloned as <root>/<repo-name>.
export const ACCOUNTS = [
  { id: "work", label: "Work", login: "zthrash_rba", scope: "org:RBMarketplace", roots: ["~/work"] },
  { id: "personal", label: "Personal", login: "zanthrash", scope: "", roots: ["~/work"] },
];

// Same four lists as gh-dash. Order = display order; a PR shows once, in the first list that has it.
export const SECTIONS = [
  { id: "needs", label: "Needs my review", q: "review-requested:@me" }, // re-review requests land here too
  { id: "reviewed", label: "Reviewed by me", q: "reviewed-by:@me -author:@me" }, // new pushes after my review: badge
  { id: "mine", label: "My pull requests", q: "author:@me" },
  { id: "involved", label: "Involved", q: "involves:@me -author:@me" },
];

// Run `cmd args` as this account: its token goes in GH_TOKEN for that one process (never in argv). If the account
// is not signed in the command fails (exit 3) instead of silently using another login.
export const asAcct = (acct, cmd, args, opts = {}) =>
  exec("sh", ["-c", 't=$(gh auth token --user "$0") || exit 3; GH_TOKEN=$t exec "$@"', acct.login, cmd, ...args], { timeout: 30000, ...opts });

const PR = `... on PullRequest {
  number title url isDraft state updatedAt headRefName headRefOid isCrossRepository
  additions deletions changedFiles reviewDecision mergeable
  repository { nameWithOwner } author { login }
  viewerLatestReview { state submittedAt commit { oid } }
  reviewRequests(first: 6) { nodes { requestedReviewer { ... on User { login } ... on Team { name } } } }
  reviewThreads(first: 100) { nodes { isResolved } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
}`;

async function graphql(acct, query, vars) {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [k, v] of Object.entries(vars)) args.push("-f", `${k}=${v}`);
  const r = await asAcct(acct, "gh", args);
  if (r.code === 3) throw new Error(`gh is not signed in as ${acct.login} (gh auth login)`);
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || "gh failed").trim().split("\n").pop().slice(0, 200));
  const d = JSON.parse(r.stdout);
  if (d.errors?.length && !d.data) throw new Error(d.errors[0].message);
  return d.data;
}

const base = (acct) => `is:pr archived:false ${acct.scope}`.trim();

// All sections in one request. Returns { [sectionId]: PR[] }, a PR only in the first section that has it.
export async function loadAll(acct) {
  const vars = {}, parts = [];
  SECTIONS.forEach((s, i) => { vars[`q${i}`] = `${base(acct)} is:open ${s.q}`; parts.push(`s${i}: search(query: $q${i}, type: ISSUE, first: 30) { nodes { ${PR} } }`); });
  const query = `query(${SECTIONS.map((_, i) => `$q${i}: String!`).join(", ")}) { ${parts.join(" ")} }`;
  const data = await graphql(acct, query, vars);
  const seen = new Set(), out = {};
  SECTIONS.forEach((s, i) => {
    out[s.id] = (data[`s${i}`]?.nodes ?? []).filter((n) => n?.number && !seen.has(n.url) && seen.add(n.url));
  });
  return out;
}

// Live search across the account's scope, any state (merged and closed too).
export async function searchPRs(acct, text) {
  // no scope (personal): limit to PRs I'm part of, or free text would search all public GitHub
  const q = `is:pr archived:false ${acct.scope || "involves:@me"} ${text} sort:updated-desc`;
  const data = await graphql(acct, `query($q: String!) { search(query: $q, type: ISSUE, first: 40) { nodes { ${PR} } } }`, { q });
  return (data.search?.nodes ?? []).filter((n) => n?.number);
}

// ---- tabs ----
// Needs you = review requested of me + PRs I reviewed that got new commits since (a re-review is owed).
// Reviewed = the rest of what I reviewed. Order in a tab: new commits first, then most recently updated.
export const TABS = [
  { id: "needs", label: "Needs you", urgent: true },
  { id: "reviewed", label: "Reviewed" },
  { id: "mine", label: "My PRs" },
  { id: "involved", label: "Involved" },
];
const byUrgency = (me) => (a, b) => (derive(b, me).newCommits - derive(a, me).newCommits) || (Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
export function tabLists(sections, me) {
  const s = sections ?? {};
  const owed = (s.reviewed ?? []).filter((p) => derive(p, me).newCommits);
  const seen = new Set(), needs = [...(s.needs ?? []), ...owed].filter((p) => !seen.has(p.url) && seen.add(p.url));
  return {
    needs: needs.sort(byUrgency(me)),
    reviewed: (s.reviewed ?? []).filter((p) => !derive(p, me).newCommits).sort(byUrgency(me)),
    mine: [...(s.mine ?? [])].sort(byUrgency(me)),
    involved: [...(s.involved ?? [])].sort(byUrgency(me)),
  };
}

// ---- what a row says about the PR ----
export function derive(pr, me) {
  const checks = pr.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null; // SUCCESS FAILURE ERROR PENDING EXPECTED
  const unresolved = (pr.reviewThreads?.nodes ?? []).filter((t) => !t.isResolved).length;
  const mine = pr.viewerLatestReview;
  // I reviewed an older commit: there are pushes I haven't seen. Not for my own PRs (my own comment there is no review debt).
  const newCommits = pr.author?.login !== me && !!(mine?.commit?.oid && pr.headRefOid && mine.commit.oid !== pr.headRefOid);
  const awaiting = (pr.reviewRequests?.nodes ?? []).map((n) => n.requestedReviewer?.login ?? n.requestedReviewer?.name).filter(Boolean);
  const failing = checks === "FAILURE" || checks === "ERROR";
  let tone = "idle"; // dot color: blocked (red) | working (amber) | done (green) | idle
  if (pr.state === "MERGED") tone = "done";
  else if (pr.state === "CLOSED" || pr.isDraft) tone = "idle";
  else if (failing || pr.reviewDecision === "CHANGES_REQUESTED" || pr.mergeable === "CONFLICTING") tone = "blocked";
  else if (pr.reviewDecision === "APPROVED" && checks !== "PENDING") tone = "done";
  else tone = "working";
  return { checks, failing, unresolved, newCommits, awaiting, tone };
}

// ---- where the repo is on disk ----
const expand = (p) => (p.startsWith("~/") ? home() + p.slice(1) : p);
export async function findClone(repoFull, acct, remembered) {
  const name = repoFull.split("/")[1];
  const cands = [remembered, ...acct.roots.map((r) => `${expand(r)}/${name}`)].filter(Boolean);
  for (const c of cands) {
    const r = await exec("test", ["-e", `${c}/.git`], { timeout: 5000 }).catch(() => null);
    if (r?.code === 0) return c;
  }
  return null;
}

export const age = (iso) => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  return s < 3600 ? `${Math.max(1, Math.round(s / 60))}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;
};
