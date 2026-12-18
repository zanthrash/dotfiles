// Review threads on a PR row (from bin/board --json pr.threadList): their states, order, and what the row and y do. Pure.

// Thread states, most urgent first. locked = a true miss whose fix is not ready: its reply must not go out alone.
// hollow: the bead is drawn empty (nothing ready yet).
export const HOLLOW = new Set(["needs-fix", "new"]);
export const STATES = {
  "fix-ready":  { label: "FIX READY",   tone: "good", rank: 0, enter: "Review fix + reply", locked: false },
  "fix-failed": { label: "FIX FAILED",  tone: "bad",  rank: 1, enter: "See why, hand to agent", locked: true },
  "drafted":    { label: "REPLY READY", tone: "warn", rank: 2, enter: "Review reply", locked: false },
  "needs-fix":  { label: "NEEDS FIX",   tone: "info", rank: 3, enter: "Fix not made yet", locked: true },
  "new":        { label: "NEW",         tone: "dim",  rank: 4, enter: "Not drafted yet", locked: true },
  "answered":   { label: "ANSWERED",    tone: "dim",  rank: 5, enter: "Nothing to do", locked: true },
};

export const sortThreads = (ts) => [...ts].filter((t) => STATES[t.state]).sort((a, b) => STATES[a.state].rank - STATES[b.state].rank);

// The row's one summary line and its top need (what Enter does on the row).
export function prSummary(ts) {
  const n = (s) => ts.filter((t) => t.state === s).length;
  const parts = [["fix-ready", "fix ready"], ["fix-failed", "fix failed"], ["drafted", "reply ready"], ["needs-fix", "needs fix"], ["new", "new"]].filter(([s]) => n(s)).map(([s, w]) => n(s) + " " + w);
  const top = sortThreads(ts)[0];
  return { line: parts.join("  ·  ") || "all answered", top: top && !STATES[top.state].locked ? top : null };
}

// What y does for one thread: the ordered steps the real thing would run. Empty = y does nothing.
export function sendPlan(t) {
  if (STATES[t.state].locked) return [];
  return t.fix ? ["push " + t.fix.sha + " (fast-forward)", "post reply with link to " + t.fix.sha] : ["post reply"];
}

// The row's need when it has threads (same shape as lifecycle needOf), or null when nothing is ready for you.
export function threadNeed(ts) {
  const s = prSummary(ts), fresh = ts.filter((t) => t.state === "new").length;
  if (!s.top && fresh) return { kind: "NEW COMMENTS", tone: "warn", head: s.line, key: "b", do: "Draft replies for " + fresh + " new thread" + (fresh === 1 ? "" : "s"),
    then: "The babysitter drafts them in the babysit tab of this space; they come back here as REPLY READY or NEEDS FIX." };
  if (!s.top) return null; const st = STATES[s.top.state];
  return { kind: st.label, tone: st.tone, head: s.line, key: "t", do: st.enter + ": " + s.top.path + ":" + s.top.line,
    then: s.top.fix ? "Pushes the fix, then posts your reply with its link." : "Posts your reply. Nothing else changes." };
}

