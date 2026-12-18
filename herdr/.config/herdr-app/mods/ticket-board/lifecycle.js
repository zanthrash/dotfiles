// The ticket lifecycle as data: one pure function from a board row to where it is, who holds it, what it needs, what happens next.
// The UI only renders this. Stage ids: plan, build, prove, review, ready, merged (the metro line).
import { nextAction } from "./logic.js";

export const METRO = ["plan", "build", "prove", "review", "ready", "merged"];
export const METRO_LABEL = { plan: "plan", build: "build", prove: "prove", review: "review", ready: "ship", merged: "merged" };

const CARD_NEED = {
  decision: ["FORK", "warn"], access: ["LOCKED DOOR", "warn"], conflict: ["MERGE CLASH", "bad"], approval: ["GREEN LIGHT?", "warn"],
  "design-comment": ["DESIGN CHAT", "warn"], unproven: ["NO PROOF", "warn"], waiting: ["STOPPED", "warn"], note: ["HEADS UP", "warn"],
};

// Where the ticket is on the line. A PR that is approved, green and mergeable is "ready"; any PR otherwise is "review".
export function stageOf(row) {
  const pr = row.pr;
  if (row.stage === "done" || row.stage === "done in Jira" || pr?.state === "MERGED") return "merged";
  if (pr && pr.state === "OPEN") return !pr.isDraft && pr.review === "APPROVED" && pr.checks === "PASSING" && !isConflict(pr) ? "ready" : "review";
  if (row.agentState === "planning") return "plan";
  if (row.agentState === "verifying" || row.agentState === "proved") return "prove";
  if (row.agentState === "building" || row.dirty || row.ahead > 0) return "build";
  return "plan";
}

const isConflict = (pr) => pr?.mergeable === "CONFLICTING" || pr?.mergeState === "DIRTY";
const humanThreads = (pr) => pr?.threads?.human ?? 0;

// What only the human can do right now, or null. Same shape the card uses: kind, tone, head, the key, what it does, what comes after.
export function needOf(row) {
  const pr = row.pr, open = pr?.state === "OPEN";
  if (row.card && (!pr || open) && stageOf(row) !== "merged") {
    const [kind, tone] = CARD_NEED[row.card.type] ?? CARD_NEED.note;
    const key = row.card.answer && row.space ? "a" : "⏎";
    return { kind, tone, head: row.card.title, key, do: nextAction(row), then: row.card.type === "waiting" || row.card.type === "unproven" ? "The agent carries on once you reply." : "The agent carries on with your answer." };
  }
  if (!open) return null;
  if (isConflict(pr)) return { kind: "MERGE CLASH", tone: "bad", head: "PR conflicts with main", key: "⏎", do: "Open the space: the agent rebases; if it cannot, pick which side wins", then: "Agent rebases and pushes." };
  if (pr.checks === "FAILING") return { kind: "CI FAILING", tone: "bad", head: "CI is red", key: "o", do: "Open the PR to see which check", then: "The babysit loop fixes it on its next pass; it stops and asks after 3 tries." };
  if (pr.review === "CHANGES_REQUESTED" || humanThreads(pr) > 0) {
    const n = humanThreads(pr);
    return { kind: "COMMENTS", tone: "bad", head: n ? `${n} human comment${n === 1 ? "" : "s"} to address` : "A reviewer asked for changes", key: "o", do: "Open the PR threads", then: "The agent answers bot comments and pushes fixes you approve." };
  }
  if (stageOf(row) === "ready") return { kind: "SHIP IT", tone: "good", head: "Approved, CI green, no conflicts", key: "o", do: "Open the PR and merge (the board never merges)", then: "Nothing. It waits for you." };
  return null;
}

// Who holds the ticket: the human, the reviewers, or the agent. Matches the "where the time went" band.
export function holderOf(row) {
  if (row.kind === "ready") return "none"; // not started: nobody holds it yet
  const st = stageOf(row);
  if (st === "merged") return "none";
  if (needOf(row)) return "you";
  return row.pr?.state === "OPEN" ? "reviewers" : "agent";
}

// The title without the noise the key list already shows: "chore(EMFTD-118): x" and "EMFTD-130 x" read as "x".
export function shortTitle(row) {
  const t = String(row.title ?? "").trim();
  const keys = [row.jira, row.ticket].filter(Boolean).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  let out = t.replace(/^\w+(\([^)]*\))?!?:\s*/, "").replace(/^(\[[^\]]*\]\s*)+/, "");
  for (const k of keys) out = out.replace(new RegExp("^" + k + "[:\\s-]+"), "");
  return out || t;
}

export function autoOf(row) {
  const pr = row.pr, st = stageOf(row);
  if (st === "merged") return "Finished. Press x to remove the worktree.";
  if (needOf(row)) return needOf(row).then;
  if (pr?.state === "OPEN") return pr.checks === "PENDING" ? "Waits for CI. The babysit loop re-checks every 5 minutes." : "Waiting on reviewers. The babysit loop keeps the branch rebased and answers bot comments.";
  return { plan: "Planning. It stops for your approval before it builds.", build: "Building and self-reviewing, up to 3 rounds.", prove: "Proving the change in the real app, then opens a draft PR." }[st] ?? "";
}

// One word of health for the colour of the current dot: bad (blocked), warn (needs a decision), good (ship it or nothing wrong), info (running).
export function healthOf(row) {
  const n = needOf(row);
  if (n) return n.tone;
  return holderOf(row) === "none" ? "good" : "info";
}

// The metro line: [{id, label, status: done|current|todo}] plus the tone of the current dot.
// Urgency from the lifecycle, so a PR that conflicts or has open comments sorts as "needs you" even when the older stage words call it approved.
// 0 needs you (red/amber), 1 ship it, 2 merged (clean up). Everything else keeps its older rank, floored at 3 so it never lands in the ship/cleanup sections.
export function rankOf(row) {
  if (row.agent || row.kind === "ready") return row.rank;
  const n = needOf(row);
  if (n) return n.tone === "good" ? 1 : 0;
  if (stageOf(row) === "merged") return 2;
  return Math.max(3, row.rank ?? 3);
}
export const withLifecycleRank = (row) => { const rank = rankOf(row); return { ...row, rank, attention: row.attention || rank === 0 }; };

// Branches and agent worktrees that are not ticket work: no PR, no ticket key, no ticket tooling, nothing waiting on you. Hidden unless asked.
export const isNoise = (row) => row.kind === "worktree" && !row.pr && !row.jira && !row.card && (row.agent || !row.managed);

export function metro(row) {
  if (row.kind === "ready") return METRO.map((id) => ({ id, label: METRO_LABEL[id], status: "todo", tone: "dim" })); // not started: an empty line
  const cur = METRO.indexOf(stageOf(row)), health = healthOf(row);
  return METRO.map((id, i) => ({ id, label: METRO_LABEL[id], status: i < cur || (id === "merged" && i === cur) ? "done" : i === cur ? "current" : "todo", tone: i === cur ? health : i < cur ? "good" : "dim" }));
}

const ok = (text) => ({ kind: "ok", text }), bad = (text) => ({ kind: "bad", text }), dim = (text) => ({ kind: "dim", text }), note = (text) => ({ kind: "note", text });

// The panel under the metro for one stage: what is known about it. Only facts the board has; "not reached yet" otherwise.
export function stageDetail(row, id) {
  const cur = METRO.indexOf(stageOf(row)), i = METRO.indexOf(id), pr = row.pr;
  if (i > cur) return [dim("Not reached yet."), dim({ build: "Next: the agent builds in up to 3 rounds.", prove: "Next: the agent runs the real app on the changed routes.", review: "Next: a draft PR and the babysit loop.", ready: "Next: approvals and green CI.", merged: "Next: you merge; the worktree gets cleaned." }[id] ?? "")];
  if (id === "plan") return [i < cur ? ok("Plan approved") : note(row.agentState === "planning" ? "Plan is being written or waits for your approval" : "No plan recorded")];
  if (id === "build") {
    const l = [];
    if (row.ahead > 0) l.push(ok(`${row.ahead} commit${row.ahead === 1 ? "" : "s"} on the branch`));
    if (row.dirty) l.push(note("Uncommitted changes in the worktree"));
    return l.length ? l : [dim("Nothing built yet")];
  }
  if (id === "prove") {
    if (row.card?.type === "unproven") return [bad(row.card.title)];
    return [i < cur || row.agentState === "proved" ? ok("Proved in the real app") : note("Proving in the real app")];
  }
  if (id === "review" || id === "ready") {
    if (!pr) return [dim("No PR yet")];
    const t = pr.threads, l = [dim(`PR #${pr.number}${pr.isDraft ? " (draft)" : ""}`)];
    l.push(pr.checks === "PASSING" ? ok("CI passing") : pr.checks === "FAILING" ? bad("CI failing") : dim(pr.checks === "PENDING" ? "CI running" : "No CI result"));
    l.push(pr.review === "APPROVED" ? ok("Approved") : pr.review === "CHANGES_REQUESTED" ? bad("Changes requested") : dim("Waiting on review"));
    if (t) l.push(t.human > 0 ? bad(`${t.human} human thread${t.human === 1 ? "" : "s"} open`) : ok("No human threads open"), ...(t.bot > 0 ? [note(`${t.bot} bot thread${t.bot === 1 ? "" : "s"} open`)] : []));
    if (pr.mergeable || pr.mergeState) l.push(isConflict(pr) ? bad("Conflicts with main") : ok("No conflicts"));
    return l;
  }
  return [pr?.state === "MERGED" ? ok(`PR #${pr.number} merged`) : ok("Finished")];
}
