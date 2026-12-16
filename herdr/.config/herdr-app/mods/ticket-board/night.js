// The overnight views: a preview of tonight's kickoff and the morning summary. Pure shaping of what bin/conductor prints with --json. Nothing here starts anything.
import { shortTitle } from "./lifecycle.js";
import { dur } from "./actions.js";

// plan: the JSON from `conductor kickoff --dry-run --json`. Skipped tickets are grouped by reason so five identical lines become one.
export function kickoffView(plan) {
  if (!plan || typeof plan !== "object") return null;
  const groups = new Map();
  for (const s of plan.skipped ?? []) groups.set(s.why, [...(groups.get(s.why) ?? []), s.id]);
  const l = plan.limits ?? {};
  return {
    stop: plan.stop ?? null,
    start: (plan.start ?? []).map((t) => ({ id: t.id, title: shortTitle({ jira: t.id, title: t.title }), base: t.base && t.base !== "origin/main" ? "stacked on " + t.base : "from main" })),
    skipped: [...groups].map(([why, ids]) => ({ why, ids })),
    chips: [
      { label: "start up to", value: String(l.cap ?? "?") },
      { label: "waiting on you", value: (plan.waiting ?? 0) + " of " + (l.maxCardsWaiting ?? "?"), hot: (plan.waiting ?? 0) >= (l.maxCardsWaiting ?? Infinity) },
      { label: "PRs in review", value: (plan.openPrs ?? 0) + " of " + (l.maxOpenPrs ?? "?"), hot: (plan.openPrs ?? 0) >= (l.maxOpenPrs ?? Infinity) },
    ],
  };
}

// m: the JSON from `conductor summary --json` ({at, items:[{id, state, bad}]}). now in ms.
// s: babysit_dry.py --save snapshot ({at, dry, prs:[{id, number, lane, quiet, acts:[{act, why, ping}]}]}). Busy PRs first, pings on top; quiet ones collapse to ids.
export function storyView(s, now) {
  if (!s || !s.at) return { empty: true, items: [], quiet: [] };
  const hours = (now - Date.parse(s.at)) / 3600e3, prs = s.prs ?? [];
  const items = prs.filter((p) => !p.quiet).sort((a, b) => Number(b.acts.some((x) => x.ping)) - Number(a.acts.some((x) => x.ping)));
  return { empty: false, dry: s.dry !== false, when: dur(hours) + " ago", stale: hours > 12, items, quiet: prs.filter((p) => p.quiet).map((p) => p.id) };
}

export function morningView(m, now) {
  if (!m || !m.at) return { empty: true, when: null, items: [] };
  const hours = (now - Date.parse(m.at)) / 3600e3;
  return { empty: false, when: dur(hours) + " ago", stale: hours > 36, items: m.items ?? [] };
}
