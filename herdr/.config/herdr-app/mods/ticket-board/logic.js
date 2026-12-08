// Pure helpers for the ticket board: no Herdr, no git, no gh. Tested with `node --test`.
// Input is the JSON from ticket-lab `bin/board --json` and `bin/ready --json`, plus Herdr's panes (space + cwd).

// Where each board stage sorts (lower = more urgent), its colour tone, and whether it counts toward the badge.
export const STAGES = {
  "PR: CI failing":          { rank: 0, tone: "bad",  attention: true },
  "PR: changes requested":   { rank: 0, tone: "bad",  attention: true },
  "PR: approved":            { rank: 1, tone: "good", attention: false },
  "merged: safe to remove":  { rank: 2, tone: "good", attention: true },
  "merged: has local work":  { rank: 2, tone: "warn", attention: false },
  "PR: in review":           { rank: 3, tone: "info", attention: false },
  "closed":                  { rank: 4, tone: "dim",  attention: false },
  "draft PR":                { rank: 5, tone: "info", attention: false },
  "building":                { rank: 5, tone: "info", attention: false },
  "stale":                   { rank: 6, tone: "dim",  attention: false },
  "empty":                   { rank: 6, tone: "dim",  attention: false },
  "ready":                   { rank: 7, tone: "dim",  attention: false },
  "stackable":               { rank: 7, tone: "dim",  attention: false },
};
const UNKNOWN = { rank: 6, tone: "dim", attention: false };
export const stageInfo = (stage) => STAGES[stage] ?? UNKNOWN;

// The Herdr space whose terminals live in `path` (or below it), by pane cwd. Returns the space id or null.
export function spaceFor(path, panes) {
  if (!path) return null;
  const root = path.replace(/\/+$/, "");
  for (const p of panes ?? []) {
    const cwd = (p.cwd ?? "").replace(/\/+$/, "");
    if (p.space && (cwd === root || cwd.startsWith(root + "/"))) return p.space;
  }
  return null;
}

// "ticket-09" < "ticket-10" < "ticket-100"; anything else compares as text.
const num = (s) => { const m = /(\d+)\s*$/.exec(s ?? ""); return m ? Number(m[1]) : Infinity; };

// board rows + ready sets + panes -> one flat list. Worktree rows come from the board; "ready to start" rows
// come from the ready sets (only `ready` and `stackable`; done, in-flight and waiting are not shown again).
export function buildRows({ board = [], ready = [], panes = [] }) {
  const rows = board.map((w) => {
    const info = stageInfo(w.stage);
    const space = spaceFor(w.path, panes);
    return {
      kind: "worktree", key: `wt:${w.path}`, repo: w.repo, repoPath: w.repo_path, jira: w.jira ?? null,
      ticket: w.ticket && w.ticket !== "-" ? w.ticket : null, title: w.pr?.title ?? null, branch: w.branch ?? null,
      path: w.path, stage: w.stage, tone: info.tone, rank: info.rank, attention: info.attention,
      pr: w.pr ?? null, dirty: Boolean(w.dirty), unpushed: w.unpushed ?? null, ahead: w.ahead ?? 0,
      ageDays: w.age_days ?? null, space,
    };
  });
  for (const set of ready) {
    for (const t of set.rows ?? []) {
      if (t.state !== "ready" && t.state !== "stackable") continue;
      const info = stageInfo(t.state);
      rows.push({
        kind: "ready", key: `ready:${set.repo_path}:${t.id}`, repo: set.repo, repoPath: set.repo_path, jira: null,
        ticket: t.id, title: t.title ?? null, branch: null, path: null, stage: t.state, tone: info.tone,
        rank: info.rank, attention: false, pr: null, dirty: false, unpushed: null, ahead: 0, ageDays: null,
        space: null, on: t.on ?? null,
      });
    }
  }
  return rows.sort((a, b) =>
    a.rank - b.rank || a.repo.localeCompare(b.repo) || num(a.ticket) - num(b.ticket) ||
    (a.ticket ?? "").localeCompare(b.ticket ?? "") || (a.ageDays ?? 0) - (b.ageDays ?? 0));
}

export const attentionCount = (rows) => rows.filter((r) => r.attention).length;

// Repo chips: most rows first, then by name.
export function repoChips(rows) {
  const n = new Map();
  for (const r of rows) n.set(r.repo, (n.get(r.repo) ?? 0) + 1);
  return [...n].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

// A chosen repo that no longer has rows falls back to "all" (null).
export const pickRepo = (rows, chosen) => (chosen && rows.some((r) => r.repo === chosen) ? chosen : null);
export const filterRepo = (rows, repo) => (repo ? rows.filter((r) => r.repo === repo) : rows);

// Short PR text for a row: "#4 passing", "#2 in review", "" when there is no PR.
export function prLabel(pr) {
  if (!pr) return "";
  const checks = { PASSING: "CI passing", FAILING: "CI failing", PENDING: "CI running" }[pr.checks] ?? "";
  const review = { APPROVED: "approved", CHANGES_REQUESTED: "changes requested" }[pr.review] ?? "";
  return [`#${pr.number}`, pr.isDraft && "draft", checks, review].filter(Boolean).join(" · ");
}

// What a row can do. `enter` is the default action; `needsConfirm` actions never run without a second step.
export function actionsFor(row) {
  if (row.kind === "ready") {
    return [
      { id: "start", key: "enter", label: row.stage === "stackable" ? `Start (stacked on ${row.on})` : "Start ticket" },
      { id: "start-next", key: "n", label: "Start next N ready tickets", prompt: "count" },
    ];
  }
  const out = [{ id: row.space ? "focus-space" : "open-space", key: "enter", label: row.space ? "Go to space" : "Open space" }];
  if (row.pr?.url) out.push({ id: "open-pr", key: "o", label: "Open PR in browser" });
  if (!row.pr && row.stage === "building") out.push({ id: "submit", key: "s", label: "Start /submit (you press Enter)" });
  if (row.stage === "merged: safe to remove") {
    out.push(row.space
      ? { id: "close-then-clean", key: "c", label: "Close space, then clean up", needsConfirm: true }
      : { id: "clean", key: "c", label: "Clean up (dry run first)", needsConfirm: true });
  }
  return out;
}

// "updated 40s ago" style label.
export function agoLabel(ms) {
  const s = Math.floor(Math.max(0, ms) / 1000);
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`;
}

// Age of a worktree for the row: "<1d" for 0.
export const ageLabel = (days) => (days == null ? "" : days < 1 ? "<1d" : `${days}d`);
