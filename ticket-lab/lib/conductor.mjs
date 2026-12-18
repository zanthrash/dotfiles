// bin/conductor kickoff|summary: the overnight run. Starts the next ready tickets (interactive Claude sessions in Herdr spaces via
// new-worktree, never claude -p), within limits you set. Config: ~/.config/ticket-lab/conductor.json
//   { "repos": [{ "path": "/abs/repo", "epic": "EMFTD-116" }], "cap": 3, "maxCardsWaiting": 3, "maxOpenPrs": 6 }
// cap = new tickets per kickoff. maxCardsWaiting = stop starting while this many tickets already wait on you. maxOpenPrs = PRs
// awaiting review before it stops adding more. Never merges, never pushes to main: the child sessions follow /ticket and /submit.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { SENSITIVE_TITLE } from "./lane.mjs";

export const DEFAULTS = { cap: 3, maxCardsWaiting: 3, maxOpenPrs: 6 };
const open = (r) => !r.pr || r.pr.state === "OPEN";

// Pure. board: rows from `board --json`; readySets: [{repo_path, rows}] from `ready --json`. Returns what to start and why the rest are skipped.
export function plan({ config, board, readySets }) {
  const c = { ...DEFAULTS, ...config };
  const start = [], skipped = [];
  const waiting = board.filter((r) => (r.card || r.needs_you) && open(r) && r.agent_state !== "done").length;
  const openPrs = board.filter((r) => r.pr?.state === "OPEN" && r.jira).length;
  const info = { waiting, openPrs, limits: { cap: c.cap, maxCardsWaiting: c.maxCardsWaiting, maxOpenPrs: c.maxOpenPrs } };
  if (waiting >= c.maxCardsWaiting) return { start, skipped, ...info, stop: waiting + " ticket(s) already wait on you (maxCardsWaiting " + c.maxCardsWaiting + ")" };
  if (openPrs >= c.maxOpenPrs) return { start, skipped, ...info, stop: openPrs + " PRs await review (maxOpenPrs " + c.maxOpenPrs + ")" };
  const room = Math.min(c.cap, c.maxOpenPrs - openPrs);
  const why = room < c.cap ? openPrs + " PRs already await review (maxOpenPrs " + c.maxOpenPrs + ")" : "over the cap (" + c.cap + ")";
  for (const set of readySets) for (const t of set.rows ?? []) {
    if (t.state !== "ready" && t.state !== "stackable") continue;
    if (start.length >= room) { skipped.push({ id: t.id, why }); continue; }
    if (/\bFOLDED\b/i.test(t.title ?? "")) { skipped.push({ id: t.id, why: "folded into another ticket" }); continue; }
    if (SENSITIVE_TITLE.test(t.title ?? "")) { skipped.push({ id: t.id, why: "title names a sensitive area: needs you" }); continue; }
    if (!t.slug) { skipped.push({ id: t.id, why: "no slug (not a Jira ticket)" }); continue; }
    start.push({ id: t.id, slug: t.slug, title: t.title, repoPath: set.repo_path, base: t.state === "stackable" ? t.on : "origin/main" });
  }
  return { start, skipped, ...info, stop: null };
}

export const prompt = (t) => `Goal: finish ticket ${t.id} (${t.title}) as one small PR. This is an overnight run: the user's standing approval replaces plan approval. Read it with: acli jira workitem view ${t.id}. Follow the /ticket skill build loop, then the /submit skill, which decides by lane (bin/lane). Lane A: it pushes a draft and marks it ready on green CI. Lane B: pushes a draft, leaves it draft. Lane C or any failing gate: stop and write .ticket/card.json (type approval or decision, with context) instead of pushing. Never merge, never push to main, no claude -p. If the ticket is already done or the plan is unclear, write the card and stop.`;

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
const CONF = path.join(os.homedir(), ".config/ticket-lab/conductor.json");
const RUNS = path.join(os.homedir(), ".cache/ticket-lab/conductor");
const bin = (n) => path.join(import.meta.dirname, "..", "bin", n);
const run = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 1 << 28 });

export function kickoff({ dry = false, capOverride = null, json = false } = {}) {
  const config = readJson(CONF, null);
  if (!config?.repos?.length) return "no config: create " + CONF + ' with {"repos":[{"path":"/abs/repo","epic":"KEY"}]}';
  if (capOverride != null) config.cap = capOverride;
  const board = JSON.parse(run(bin("board"), ["--json"]).stdout || "[]");
  const boardRows = Array.isArray(board) ? board : board.board ?? [];
  const readySets = config.repos.map((r) => {
    const out = run(bin("ready"), ["--json", "--next", "20", ...(r.epic ? ["--epic", r.epic] : []), r.path]).stdout;
    return { repo_path: r.path, rows: JSON.parse(out || "[]") };
  });
  const p = plan({ config, board: boardRows, readySets });
  if (json) return JSON.stringify({ ...p, dry: true }); // a preview only: the board shows it and never starts anything
  const lines = [p.stop ? "STOP: " + p.stop : "start " + p.start.length + ": " + p.start.map((t) => t.id).join(", "), ...p.skipped.map((s) => "skip " + s.id + ": " + s.why)];
  if (dry || !p.start.length) return lines.join("\n");
  fs.mkdirSync(RUNS, { recursive: true });
  const started = [];
  for (const t of p.start) {
    const pf = path.join(RUNS, t.slug + "-prompt.md"); fs.writeFileSync(pf, prompt(t));
    const r = run(bin("new-worktree"), ["create", t.repoPath, "--base", t.base, "--name", t.slug, "--open", "claude", "--prompt-file", pf]);
    started.push({ ...t, ok: r.status === 0, out: (r.stdout + r.stderr).trim().slice(-300) });
    lines.push((r.status === 0 ? "started " : "FAILED ") + t.id);
  }
  fs.writeFileSync(path.join(RUNS, new Date().toISOString().slice(0, 10) + ".json"), JSON.stringify({ at: new Date().toISOString(), started }, null, 1));
  return lines.join("\n");
}

// Pure: markdown for the morning. rows = board rows; run = the kickoff log.
export function summaryItems({ rows, run: r }) {
  return (r?.started ?? []).map((t) => {
    const w = rows.find((x) => x.branch === t.slug);
    const state = !t.ok ? "FAILED to start: " + t.out : !w ? "worktree not found" : w.pr ? `PR #${w.pr.number} ${w.pr.isDraft ? "draft" : "ready"}, checks ${w.pr.checks}, review ${w.pr.review}` : w.card ? "needs you: " + w.card.title : "no PR yet, agent state " + (w.agent_state ?? "unknown");
    return { id: t.id, state, bad: !t.ok || Boolean(w?.card) || w?.pr?.checks === "FAILING" };
  });
}

export function summary({ rows, run: r }) {
  if (!r) return "No overnight run logged.";
  return ["# Overnight " + r.at.slice(0, 10), "", ...summaryItems({ rows, run: r }).map((i) => "- " + i.id + ": " + i.state)].join("\n");
}

export function morning({ json = false } = {}) {
  const days = fs.existsSync(RUNS) ? fs.readdirSync(RUNS).filter((f) => f.endsWith(".json")).sort() : [];
  const r = days.length ? readJson(path.join(RUNS, days.at(-1)), null) : null;
  const b = JSON.parse(run(bin("board"), ["--json"]).stdout || "[]");
  const rows = Array.isArray(b) ? b : b.board ?? [];
  if (json) return JSON.stringify({ at: r?.at ?? null, items: summaryItems({ rows, run: r }) });
  const text = summary({ rows, run: r });
  fs.mkdirSync(path.dirname(RUNS), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(RUNS), "morning.md"), text + "\n");
  return text;
}
