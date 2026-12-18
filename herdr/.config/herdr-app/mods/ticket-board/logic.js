// Pure helpers for the ticket board: no Herdr, no git, no gh. Tested with `node --test`.
// Input is the JSON from ticket-lab `bin/board --json` and `bin/ready --json`, plus Herdr's panes (space + cwd).

// Where each board stage sorts (lower = more urgent), its colour tone, and whether it counts toward the badge.
export const STAGES = {
  "needs you":               { rank: 0, tone: "bad",  attention: true },
  "done in Jira":            { rank: 2, tone: "good", attention: true },
  "done":                    { rank: 2, tone: "good", attention: true },
  "PR: CI failing":          { rank: 0, tone: "bad",  attention: true },
  "PR: changes requested":   { rank: 0, tone: "bad",  attention: true },
  "PR: approved":            { rank: 1, tone: "good", attention: false },
  "merged: safe to remove":  { rank: 2, tone: "good", attention: true },
  "merged: has local work":  { rank: 2, tone: "warn", attention: false },
  "PR: in review":           { rank: 3, tone: "info", attention: false },
  "closed":                  { rank: 4, tone: "dim",  attention: false },
  "draft PR":                { rank: 5, tone: "info", attention: false },
  "building":                { rank: 5, tone: "info", attention: false },
  "planning":                { rank: 5, tone: "info", attention: false },
  "verifying":               { rank: 5, tone: "info", attention: false },
  "proved":                  { rank: 4, tone: "good", attention: false },
  "stale":                   { rank: 6, tone: "dim",  attention: false },
  "empty":                   { rank: 6, tone: "dim",  attention: false },
  "ready":                   { rank: 7, tone: "dim",  attention: false },
  "stackable":               { rank: 7, tone: "dim",  attention: false },
};
const UNKNOWN = { rank: 6, tone: "dim", attention: false };
export const AGENT_RANK = 8;
export const stageInfo = (stage) => STAGES[stage] ?? UNKNOWN;

// Worktrees an agent harness made (Claude Code's own and the factory plugin's), told apart by where they live.
export const isAgentPath = (p) => /\/\.claude\/worktrees\/|\/factory\/worktrees\//.test(p ?? "");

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

// The most active status of the agent terminals in `path`: working > blocked > idle. null when no pane is there.
// Herdr tracks it, so the board knows an agent stopped even when the agent wrote no card.
export function agentStatusFor(path, panes) {
  const root = (path ?? "").replace(/\/+$/, "");
  const s = (panes ?? []).filter((p) => root && p.status && ((p.cwd ?? "").replace(/\/+$/, "") === root || (p.cwd ?? "").startsWith(root + "/"))).map((p) => p.status);
  return s.includes("working") ? "working" : s.includes("blocked") || s.includes("error") ? "blocked" : s.length ? "idle" : null;
}

// "ticket-09" < "ticket-10" < "ticket-100"; anything else compares as text.
const num = (s) => { const m = /(\d+)\s*$/.exec(s ?? ""); return m ? Number(m[1]) : Infinity; };

// board rows + ready sets + panes -> one flat list. Worktree rows come from the board; "ready to start" rows
// come from the ready sets (only `ready` and `stackable`; done, in-flight and waiting are not shown again).
const CARD_LABEL = { waiting: "waiting", unproven: "unproven", decision: "decision", access: "access", conflict: "conflict", "design-comment": "design comment", approval: "approval", note: "needs you" };

export function buildRows({ board = [], ready = [], panes = [] }) {
  // Ticket titles from the epic data, so a branch with no commits of its own still says what the ticket is (not main's last commit).
  const titles = new Map(), jiraState = new Map();
  for (const set of ready) for (const t of set.rows ?? []) { if (t.title) titles.set(t.id, t.title); jiraState.set(t.id, t.state); }
  const rows = board.map((w) => {
    // An agent worktree with no PR is not ticket work: it gets its own section and stays out of the badge.
    const agent = isAgentPath(w.path) && !w.pr;
    const space = spaceFor(w.path, panes);
    // A stopped agent with no card still needs you: before a PR any stop is for the human, after one only "blocked" is.
    const st = agentStatusFor(w.path, panes);
    const open = !w.pr || w.pr.state === "OPEN";
    let card = w.card ?? (w.needs_you ? { type: "note", title: w.needs_you, context: [], answer: null } : null);
    // Only worktrees the ticket tools manage (.ticket/): an idle session someone left open is not a ticket waiting.
    if (!agent && !card && space && w.managed && open && (st === "blocked" || (st === "idle" && !w.pr))) {
      card = { type: "waiting", title: st === "blocked" ? "agent is blocked (a permission or a question)" : "agent stopped and is waiting for your reply", context: ["agent wrote no card, so this is a guess from its state", `state: ${w.agent_state ?? "not recorded"}`, w.dirty ? "uncommitted changes in the worktree" : "worktree clean", w.pr ? "PR is open" : "no PR yet"], answer: null };
    }
    // The ticket is finished with no open PR (Jira says done, or the agent recorded state "done"): nothing is waiting on you, however idle the agent looks.
    const finished = !agent && !w.pr && (jiraState.get(w.jira) === "done" || jiraState.get(w.ticket) === "done" || w.agent_state === "done");
    const needs = Boolean(card) && open && !finished;
    const stage = finished ? (w.agent_state === "done" ? "done" : "done in Jira") : needs ? CARD_LABEL[card.type] ?? "needs you" : w.stage;
    const info = agent ? { rank: AGENT_RANK, tone: "dim", attention: false } : stageInfo(stage === (CARD_LABEL[card?.type] ?? "needs you") && needs ? "needs you" : stage);
    const reason = needs ? card.title : null;
    return {
      agent, managed: Boolean(w.managed),
      kind: "worktree", key: `wt:${w.path}`, repo: w.repo, repoPath: w.repo_path, jira: w.jira ?? null,
      ticket: w.ticket && w.ticket !== "-" ? w.ticket : null, title: w.pr?.title ?? titles.get(w.jira) ?? titles.get(w.ticket) ?? null, branch: w.branch ?? null,
      path: w.path, card: finished ? null : card, reason, agentState: w.agent_state ?? null, stage, tone: info.tone, rank: info.rank, attention: info.attention,
      pr: w.pr ?? null, dirty: Boolean(w.dirty), unpushed: w.unpushed ?? null, ahead: w.ahead ?? 0,
      ageDays: w.age_days ?? null, subject: w.subject ?? null, space,
    };
  });
  for (const set of ready) {
    for (const t of set.rows ?? []) {
      if (t.state !== "ready" && t.state !== "stackable") continue;
      const info = stageInfo(t.state);
      rows.push({
        kind: "ready", agent: false, key: `ready:${set.repo_path}:${t.id}`, repo: set.repo, repoPath: set.repo_path, jira: t.slug ? t.id : null,
        ticket: t.id, file: t.file ?? null, slug: t.slug ?? null, title: t.title ?? null, branch: null, path: null, stage: t.state, tone: info.tone,
        rank: info.rank, attention: false, pr: null, dirty: false, unpushed: null, ahead: 0, ageDays: null, subject: null,
        space: null, on: t.on ?? null,
      });
    }
  }
  return rows.sort((a, b) =>
    a.rank - b.rank || a.repo.localeCompare(b.repo) || num(a.ticket) - num(b.ticket) ||
    (a.ticket ?? "").localeCompare(b.ticket ?? "") || (a.ageDays ?? 0) - (b.ageDays ?? 0));
}

export const attentionCount = (rows) => rows.filter((r) => r.attention).length;

// The header badge: what needs a decision (rank 0) apart from housekeeping (merged worktrees to remove).
export function badgeCounts(rows) {
  const att = rows.filter((r) => r.attention);
  return { needs: att.filter((r) => r.rank === 0).length, cleanup: att.filter((r) => r.rank !== 0).length };
}

// The strip under the list for the selected row: what it needs and what each key does. [] when there is nothing to add.
export function detailLines(row) {
  if (!row?.card) return [];
  const c = row.card;
  const head = [row.jira ?? row.ticket ?? row.branch, row.title].filter(Boolean).join("  ");
  return [
    head,
    c.title,
    ...(c.context ?? []).slice(0, 5),
    ...(c.recommend ? [`Recommend: ${c.recommend}`] : []),
    ...(c.alternative ? [`Alternative: ${c.alternative}`] : []),
    "→ " + nextAction(row),
    c.answer && row.space ? `a  answers "${c.answer}" for you (asks first)    ⏎  go to the space` : row.space ? "⏎  go to the space" : "⏎  open the space",
  ].filter(Boolean);
}


// ---- the card shown for a row that needs you: a headline, what happened, the options, one clear action ----
const CARD_KIND = {
  decision: { icon: "🔀", label: "FORK IN THE ROAD" }, access: { icon: "🔑", label: "LOCKED DOOR" }, conflict: { icon: "💥", label: "MERGE CLASH" },
  approval: { icon: "🚦", label: "GREEN LIGHT?" }, "design-comment": { icon: "💬", label: "DESIGN CHAT" }, unproven: { icon: "🧪", label: "NO PROOF YET" },
  waiting: { icon: "⏳", label: "AGENT STOPPED" }, note: { icon: "📌", label: "HEADS UP" },
};
// ponytail: facts are tagged by keyword. Cards may pass {kind: "ok"|"bad"|"note", text} to say it themselves.
const BAD = /\b(fail\w*|blocked|can't|cannot|not bypass\w*|error\w*|refus\w*|stuck|ambiguous|missing)\b/i;
const OK = /\b(pass\w*|built|done|green|clean|proved)\b/i;
export const factKind = (s) => (BAD.test(s) ? "bad" : OK.test(s) ? "ok" : "note");

// "2: add a rule (needs sign-off)" ... "1: promote X; or 3: copy Y" -> [{n, label, note, recommended}], [] unless 2+ options are found.
export function parseOptions({ recommend, alternative, answer }) {
  const text = [recommend, alternative].filter(Boolean).join(" ; ");
  const hits = [...text.matchAll(/(?:^|[\s;.,]|\bor\s)(\d)\s*[:)]\s*/g)];
  const opts = hits.map((m, i) => {
    const raw = text.slice(m.index + m[0].length, hits[i + 1]?.index ?? text.length).replace(/[\s.;,]+(or)?\s*$/i, "").trim();
    const [head, ...rest] = raw.split(/\s*;\s*/); // "label; why it helps"
    const note = /\(([^)]*(?:sign-off|approv|needs|careful|risk)[^)]*)\)/i.exec(head)?.[1] ?? null;
    return { n: m[1], label: head.replace(/\s*\([^)]*(?:sign-off|approv|needs|careful|risk)[^)]*\)/i, "").trim(), why: rest.join("; "), note, recommended: false };
  });
  if (opts.length < 2) return [];
  const rec = /^\s*(\d)\s*[:)]/.exec(recommend ?? "")?.[1] ?? answer;
  for (const o of opts) o.recommended = o.n === rec;
  return opts.sort((a, b) => a.n.localeCompare(b.n));
}

export function cardView(row) {
  const c = row?.card;
  if (!c) return null;
  const kind = CARD_KIND[c.type] ?? CARD_KIND.note;
  const facts = (c.context ?? []).map((f) => (typeof f === "string" ? { kind: factKind(f), text: f } : f));
  const space = Boolean(row.space);
  let options = parseOptions(c);
  // a card with no numbered choices still has a recommendation: it becomes the one highlighted option, and "instead" a plain line
  if (!options.length && c.recommend) {
    options = [{ n: c.answer ?? null, label: c.recommend.replace(/^\s*(yes|do)\s*[:-]\s*/i, ""), why: "", note: null, recommended: true }];
    if (c.alternative) options.push({ n: null, label: c.alternative, why: "", note: null, recommended: false });
  }
  // the recommended option first, then the rest in order; each says which key picks it (a = the recommended one, a digit = that option)
  options.sort((x, y) => Number(y.recommended) - Number(x.recommended) || String(x.n).localeCompare(String(y.n)));
  for (const o of options) o.key = !space || o.n == null ? null : o.recommended ? "a" : /^\d$/.test(o.n) ? o.n : null;
  const hasPick = options.some((o) => o.key);
  const alt = hasPick ? { key: "⏎", title: "Open the space and answer in your own words" } : { key: "⏎", title: space ? "Open the space" : "Open a space", sub: nextAction(row) };
  return { kind, who: row.jira ?? row.ticket ?? row.branch ?? "", ticket: row.title ?? "", headline: c.title, facts: facts.slice(0, 4), moreFacts: Math.max(0, facts.length - 4), options, alt };
}

// The answer to type for a pressed key: "a" = the recommended option, a digit = that numbered option. null when nothing matches.
export function answerFor(row, key) {
  const v = cardView(row);
  const o = v?.options.find((x) => x.key === key);
  return o?.n != null && /^[A-Za-z0-9]{1,24}$/.test(String(o.n)) ? String(o.n) : null;
}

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
      { id: "start-next", key: "n", label: "Start next N", prompt: "count" },
    ];
  }
  const out = [{ id: row.space ? "focus-space" : "open-space", key: "enter", label: row.space ? "Go to space" : "Open space" }];
  if (row.pr?.url) out.push({ id: "open-pr", key: "o", label: "Open PR in browser" });
  else if ((row.stage === "done" || row.stage === "done in Jira") && row.branch && row.repo_path) out.push({ id: "open-pr", key: "o", label: "Find and open its PR" }); // labelled merged, but no PR was matched to the branch
  if (row.card?.answer && row.space) out.push({ id: "accept", key: "a", label: `Accept: ${row.card.answer}`, needsConfirm: true });
  if (!row.pr && !row.agent && (row.stage === "building" || row.agentState === "proved")) out.push({ id: "submit", key: "s", label: "Submit (types /submit and sends it)" });
  if (row.agent || row.stage === "done" || row.stage === "done in Jira") out.push({ id: "remove-agent", key: "x", label: "Remove worktree (keeps branch)", needsConfirm: true });
  if (row.stage === "merged: safe to remove") {
    out.push(row.space
      ? { id: "close-then-clean", key: "c", label: "Close space, clean up merged", needsConfirm: true }
      : { id: "clean", key: "c", label: "Clean up merged", needsConfirm: true });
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

// ---- sections: the list is one urgency order, cut into four labelled chunks ----
export const sectionOf = (rank) => (rank >= AGENT_RANK ? "Agent worktrees" : rank === 0 ? "Needs you" : rank <= 2 ? "Ship it, or clean up" : rank <= 6 ? "In flight" : "Ready to start");

// rows -> [{type:"section",label,count} | {type:"row",row,index}], where index is the row's position in `rows`.
export function withSections(rows) {
  const counts = new Map();
  for (const r of rows) counts.set(sectionOf(r.rank), (counts.get(sectionOf(r.rank)) ?? 0) + 1);
  const out = []; let last = null;
  rows.forEach((row, index) => {
    const label = sectionOf(row.rank);
    if (label !== last) { out.push({ type: "section", label, count: counts.get(label) }); last = label; }
    out.push({ type: "row", row, index });
  });
  return out;
}

// ---- vim keys ----
// state: { mode: "normal" | "count" | "confirm", pending: "" | "g", strict?: true (confirm needs y, not Enter) }. Returns { cmd, n?, pending }; cmd null = ignore.
export function keyCommand(e, state = {}) {
  const mode = state.mode ?? "normal";
  const m = e.modifiers ?? {};
  // Named keys ("enter", "escape", "down") arrive with a control character in key_char ("\n", "\u001b"), so the name wins;
  // a printable key ("j", "G", "?") is read from key_char, which carries the shift.
  const k = e.key && e.key.length > 1 ? e.key : e.key_char && e.key_char.length === 1 ? e.key_char : e.key;
  const done = (cmd, extra = {}) => ({ cmd, pending: "", ...extra });
  if (mode === "count") {
    if (k === "escape" || k === "q") return done("cancel");
    return /^[1-9]$/.test(k) && !m.control ? done("start-next", { n: Number(k) }) : done(null);
  }
  if (mode === "confirm") {
    if (k === "y" || (k === "enter" && !state.strict)) return done("confirm"); // strict: only an explicit y
    if (k === "n" || k === "q" || k === "escape") return done("cancel");
    return done(null);
  }
  if (m.control) {
    if (k === "d") return done("half-down");
    if (k === "u") return done("half-up");
    if (k === "n") return done("down");
    if (k === "p") return done("up");
    return done(null);
  }
  if (m.alt || m.platform || m.cmd) return done(null);
  if (k === "g") return state.pending === "g" ? done("top") : { cmd: null, pending: "g" };
  switch (k) {
    case "j": case "down": return done("down");
    case "k": case "up": return done("up");
    case "G": return done("bottom");
    case "h": case "left": return done("stage-prev");
    case "l": case "right": return done("stage-next");
    case "A": return done("toggle-noise");
    case "d": return done("draft");
    case "y": return done("copy-reply"); // inside a PR's threads only
    case "b": return done("babysit");
    case "t": return done("threads"); // into the PR's review threads (Enter stays "go to space")
    case "K": return done("kickoff");
    case "m": return done("morning");
    case "H": return done("repo-prev");
    case "L": return done("repo-next");
    case "tab": return done("next-need");
    case "enter": return done("enter");
    case "o": return done("open-pr");
    case "s": return done("submit");
    case "a": return done("accept");
    case "1": case "2": case "3": case "4": case "5": case "6": case "7": case "8": case "9": return done("pick", { n: k });
    case "c": return done("clean");
    case "x": return done("remove");
    case "n": return done("count");
    case "r": return done("refresh");
    case "?": return done("help");
    case "q": case "escape": return done("close");
    default: return done(null);
  }
}

// New selection for a movement command. `page` is how many rows half a screen holds.
export function moveSel(sel, len, cmd, page = 5) {
  if (len <= 0) return 0;
  const clamp = (n) => Math.max(0, Math.min(len - 1, n));
  switch (cmd) {
    case "down": return clamp(sel + 1);
    case "up": return clamp(sel - 1);
    case "top": return 0;
    case "bottom": return len - 1;
    case "half-down": return clamp(sel + page);
    case "half-up": return clamp(sel - page);
    default: return clamp(sel);
  }
}

// h / l: previous or next repo chip, with "all" (null) at the left end. Stops at the ends instead of wrapping.
export function cycleRepo(chips, current, dir) {
  const order = [null, ...chips.map((c) => c.name)];
  const i = Math.max(0, order.indexOf(current));
  return order[Math.max(0, Math.min(order.length - 1, i + dir))];
}

// ---- starting a ready ticket ----
// "10-stock-vocabulary-tell.md" + ticket-10 -> "ticket-10-stock-vocabulary-tell"
// A Jira row already carries its slug ("EMFTD-123-short-title", made by bin/ready).
export function ticketSlug(id, file, slug) {
  if (slug) return slug;
  const name = (file ?? "").replace(/\.md$/i, "").replace(/^\d+-/, "");
  return name ? `${id}-${name}` : id;
}

// The ref a ready ticket's worktree branches from: the default branch, or its one in-flight blocker's branch.
export function baseFor(row, rows, defaultRef) {
  if (row.stage !== "stackable") return defaultRef ?? null;
  return rows.find((r) => r.kind === "worktree" && r.repo === row.repo && r.ticket === row.on)?.branch ?? null;
}

// ---- cleanup dry run ----
// `bin/cleanup` output -> what it would remove and skip.
export function parseCleanup(text) {
  const out = { remove: [], ask: [], skip: [] };
  for (const line of (text ?? "").split("\n")) {
    const m = /^\s+(remove|ask|skip)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line);
    if (!m) continue;
    const [, verb, repo, branch, rest] = m;
    if (verb === "remove") { const pr = /(#\d+)\s+(\/\S+)\s*$/.exec(rest); out.remove.push({ repo, branch, pr: pr?.[1] ?? "", path: pr?.[2] ?? "" }); }
    else if (verb === "ask") out.ask.push({ repo, branch, items: rest.split(" | ").map((s) => { const i = s.indexOf(": "); return { kind: s.slice(0, i), text: s.slice(i + 2).trim() }; }) });
    else out.skip.push({ repo, branch, why: rest.trim() });
  }
  return out;
}

// ---- contrast (WCAG) ----
function rgb(hex) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(hex ?? "").trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
export function contrast(a, b) {
  const x = rgb(a), y = rgb(b);
  if (!x || !y) return null;
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}
const hex2 = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

// The colour closest to `color` that reads at `min`:1 on every background in `bgs`, by blending toward `toward`
// (the theme's foreground). Returns `color` unchanged when it already passes or any input is not a hex colour.
export function readable(color, bgs, toward, min = 4.5) {
  const c = rgb(color), t = rgb(toward);
  if (!c || !t || !bgs.length || bgs.some((b) => !rgb(b))) return color;
  const worst = (col) => Math.min(...bgs.map((b) => contrast(hex2(col), b)));
  if (worst(c) >= min) return color;
  for (let i = 1; i <= 20; i++) {
    const col = c.map((v, k) => v + (t[k] - v) * (i / 20));
    if (worst(col) >= min) return hex2(col);
  }
  return toward;
}

// The row's second line: the PR title when there is a PR, else the branch's last commit subject. Nothing else is mixed in.
// What the person should do about a row, in one sentence, from the situation (not from text the agent wrote). "" when nothing.
export function nextAction(row) {
  if (row?.stage === "done" || row?.stage === "done in Jira") return "Finished. Nothing to do. Press x to remove the worktree.";
  const c = row?.card;
  if (!c) return "";
  if (c.type === "unproven") return "No proof exists for this code. In the space tell it: run ticket-lab/bin/prove (or prove --na with a reason).";
  if (c.type === "waiting") {
    if (row.agentState === "planning") return "Its plan is ready. Open the space, read it, then reply yes to start building or say what to change.";
    if (row.agentState === "building" || row.agentState === "verifying") return "It stopped mid-work. Open the space and tell it to continue, or read why it stopped.";
    if (row.agentState === "proved") return "Proved. Press s to send /submit.";
    return "Open the space, read its last message and reply.";
  }
  if (c.answer) return `Press a to answer "${c.answer}", or open the space to answer in your own words.`;
  return "Open the space and answer its question.";
}

export function subtitle(row) {
  if (row.reason) {
    const lead = row.card && (row.card.type === "waiting" || row.card.type === "unproven") ? nextAction(row) : row.reason;
    return row.title ? `${lead}  ·  ${row.title}` : lead;
  }
  if (row.title) return row.title;
  return row.kind === "worktree" ? row.subject ?? "" : "";
}

// What the branch holds beyond its base, for the PR column of a row with no PR: "1 commit ahead", "3 commits ahead · uncommitted".
export function changeLabel(row) {
  if (row.kind !== "worktree" || row.pr) return "";
  const bits = [];
  if (row.ahead > 0) bits.push(`${row.ahead} commit${row.ahead === 1 ? "" : "s"} ahead`);
  if (row.dirty) bits.push("uncommitted");
  return bits.join(" · ");
}

// Why an agent worktree cannot be removed right now, or null. Removal never forces: uncommitted changes and an open space block it.
export function removeBlocker(row) {
  if (!row.agent) return "Not an agent worktree";
  if (row.space) return "Close its space first (a session may be running in it)";
  if (row.dirty) return "It has uncommitted changes: open it and commit or discard them first";
  return null;
}

// `git log --oneline --not --remotes` output -> what exists only on this machine.
export function localOnlyCommits(text) {
  const lines = (text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  return { count: lines.length, lines };
}

// What `c` can do for a row, given the dry run. `ask` = removable only after the person confirms stopping live processes
// and/or losing uncommitted or unpushed work (listed in items); the row's own ask is offered, other rows' asks stay out.
// A confirm line that says what will happen and how serious it is: icon, word and colour by kind.
export const CONFIRM_STYLE = {
  lose:   { icon: "✖", tone: "bad" },   // work that will be gone
  remove: { icon: "✕", tone: "bad" },   // folder and local branch
  stop:   { icon: "■", tone: "warn" },  // running processes
  close:  { icon: "⊗", tone: "warn" },  // the Herdr space and its agent
  ask:    { icon: "?", tone: "warn" },
  keep:   { icon: "✓", tone: "good" },  // what is not touched
  info:   { icon: "·", tone: "dim" },
};
export const cl = (kind, text) => ({ kind, text });

export function cleanupChoice(plan, row) {
  const asked = plan.ask.find((x) => x.branch === row.branch) ?? null;
  const mine = asked ?? plan.skip.find((x) => x.branch === row.branch) ?? null;
  const others = [...plan.ask.filter((x) => x !== asked).map((x) => ({ ...x, why: x.items.map((i) => i.kind).join(" + ") + ": clean it up from its own row" })), ...plan.skip.filter((x) => x !== mine)];
  return { remove: plan.remove, asked, mine: asked ? null : mine, others, total: plan.remove.length + (asked ? 1 : 0) };
}

// The terminal to type /submit into: a terminal pane whose folder is the worktree (or below it), preferring one running an agent.
export function submitTarget(panes, path) {
  const root = (path ?? "").replace(/\/+$/, "");
  const here = (panes ?? []).filter((p) => p.terminal && root && (p.cwd ?? "").replace(/\/+$/, "").startsWith(root) && ((p.cwd ?? "").replace(/\/+$/, "") === root || (p.cwd ?? "").startsWith(root + "/")));
  return (here.find((p) => p.status) ?? here[0])?.terminal ?? null;
}

// The keys that answer a card: its alphanumeric answer, then enter. The board never types anything else.
export const answerKeys = (answer) => (/^[A-Za-z0-9]{1,24}$/.test(answer ?? "") ? ["ctrl-u", ...answer, "enter"] : null); // ctrl-u first: clears anything already typed in the prompt, so the answer arrives alone

// Typed into the agent, then sent. Named keys use keys.json spelling.
export const SUBMIT_KEYS = ["/", "s", "u", "b", "m", "i", "t", "enter"];
