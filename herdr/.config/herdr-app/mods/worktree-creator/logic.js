// Pure helpers for the worktree creator: no Herdr, no git. Tested with `node --test`.

export const DEFAULT_ROOTS = ["~/work", "~/play", "~/spike"];

// Roots file content -> list of roots. Anything unusable falls back to the defaults (the file is optional).
export function parseRoots(text) {
  try {
    const d = JSON.parse(text);
    const roots = Array.isArray(d) ? d : d?.roots;
    if (Array.isArray(roots) && roots.length && roots.every((r) => typeof r === "string" && r)) return roots;
  } catch { /* fall through */ }
  return DEFAULT_ROOTS;
}

// Optional "node": "/path/to/node" in the same file, for machines where node is not in a standard place.
export function parseNode(text) {
  try { const n = JSON.parse(text)?.node; return typeof n === "string" && n ? n : null; } catch { return null; }
}

export const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? home + p.slice(1) : p);
export const abbreviateHome = (p, home) => (p === home ? "~" : p.startsWith(home + "/") ? "~" + p.slice(home.length) : p);

// Subsequence match: every character of `q` appears in `s` in order. Returns a score (lower is better) or -1.
// Prefers matches that are contiguous and start early or at a word boundary.
export function fuzzyScore(q, s) {
  q = (q ?? "").toLowerCase().replace(/\s+/g, ""); s = s.toLowerCase();
  if (!q) return 0;
  let score = 0, last = -1, from = 0;
  for (const ch of q) {
    const i = s.indexOf(ch, from);
    if (i < 0) return -1;
    score += last < 0 ? i : i - last - 1;              // gaps cost
    if (i > 0 && !/[a-z0-9]/.test(s[i - 1])) score -= 1; // word-boundary bonus
    last = i; from = i + 1;
  }
  return score;
}

export function fuzzyFilter(items, q, text) {
  return items.map((it) => ({ it, s: fuzzyScore(q, text(it)) })).filter((x) => x.s >= 0)
    .sort((a, b) => a.s - b.s).map((x) => x.it); // stable: ties keep input order
}

// Repos matching the filter (against the full path), recently used first when the filter is empty.
export function rankRepos(repos, recent, filter) {
  const idx = (r) => { const i = recent.indexOf(r.path); return i < 0 ? Infinity : i; };
  const base = [...repos].sort((a, b) => idx(a) - idx(b) || a.path.localeCompare(b.path));
  return (filter ?? "").trim() ? fuzzyFilter(base, filter, (r) => r.path) : base;
}

// Rows for the base picker: the default branch first, then the rest in the order given; filtered fuzzily.
// A typed filter that matches nothing yields one "new base" row so an unlisted ref can still be used.
export function baseRows(branches, defaultName, filter) {
  const ordered = [...branches].sort((a, b) => (b.name === defaultName) - (a.name === defaultName));
  const f = (filter ?? "").trim();
  const hits = f ? fuzzyFilter(ordered, f, (b) => b.name) : ordered;
  if (f && !hits.length) return [{ name: f, ref: f, kind: "typed", worktree: null }];
  return hits;
}

// Quick sync check for the name field; the real check (git check-ref-format) runs in the CLI.
export function quickNameProblem(name) {
  if (!name) return "Type a name, e.g. PROJ-123-add-export or just a slug";
  if (name.length > 100) return "Too long (100 characters at most)";
  if (/[\s~^:?*\[\\]|\.\.|\/\/|^[-\/.]|[\/.]$|\.lock$|@\{/.test(name)) return "Not a valid branch name";
  return null;
}

export const spaceName = (repoName, name) => `${repoName} · ${name}`;
