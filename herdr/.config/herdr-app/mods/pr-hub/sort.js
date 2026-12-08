// Sort + group for one tab's rows. Pure (no herdr imports) so test-sort.mjs runs under node.
// ponytail: one fixed direction per sort (newest, biggest, A-Z, blocked first); add a reverse key if wanted.
export const SORTS = [
  { id: "urgency", label: "Urgency" }, { id: "updated", label: "Updated" }, { id: "repo", label: "Repo" },
  { id: "author", label: "Author" }, { id: "size", label: "Size" }, { id: "status", label: "Status" },
];
export const GROUPS = [{ id: "none", label: "None" }, { id: "repo", label: "Repo" }, { id: "author", label: "Author" }, { id: "status", label: "Status" }];
const RANK = { blocked: 0, working: 1, done: 2, idle: 3 };
const STATUS = ["Blocked", "In progress", "Ready", "Draft / closed"];
const t = (p) => Date.parse(p.updatedAt) || 0;
const repo = (p) => p.repository.nameWithOwner;
const author = (p) => p.author?.login ?? "?";
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// rows come in urgency order (tabLists), and Array.sort is stable, so ties keep it.
// info(pr) = derive(pr, me). Returns [{ label|null, rows }].
export function arrange(rows, sort, group, info) {
  const by = {
    urgency: () => 0,
    updated: (a, b) => t(b) - t(a),
    repo: (a, b) => cmp(repo(a), repo(b)),
    author: (a, b) => cmp(author(a), author(b)),
    size: (a, b) => (b.additions + b.deletions) - (a.additions + a.deletions),
    status: (a, b) => RANK[info(a).tone] - RANK[info(b).tone],
  }[sort] ?? (() => 0);
  const sorted = [...rows].sort(by);
  if (group === "none" || !group) return [{ label: null, rows: sorted }];
  const key = { repo, author, status: (p) => RANK[info(p).tone] }[group];
  const groups = new Map();
  for (const p of sorted) { const k = key(p); (groups.get(k) ?? groups.set(k, []).get(k)).push(p); }
  return [...groups.keys()].sort(cmp).map((k) => ({ label: group === "status" ? STATUS[k] : k, rows: groups.get(k) }));
}
