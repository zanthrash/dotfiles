// "Where the time went": pure helpers that turn timeband.py's segments into bar weights and shares. No Herdr, no I/O.
export const WHO = ["agent", "you", "reviewers"];
export const WHO_LABEL = { agent: "agent working", you: "waiting on you", reviewers: "waiting on reviewers and CI" };

// One ticket's bar over the window [now - span, now]: a leading gap plus segments, each as a weight (percent of the window).
// entry: {segments: [[who, startMs, endMs]], touches: [ms]}. Segments outside the window are clipped; unknown holders are dropped.
export function bandBar(entry, now, spanMs) {
  const lo = now - spanMs, segs = [], touches = [];
  let cursor = 0;
  for (const [who, a, b] of [...(entry?.segments ?? [])].sort((x, y) => x[1] - y[1])) {
    if (!WHO.includes(who)) continue;
    const s = Math.max(a, lo), e = Math.min(b, now);
    if (e <= s) continue;
    const left = ((s - lo) / spanMs) * 100, width = ((e - s) / spanMs) * 100;
    if (left > cursor + 0.01) segs.push({ who: null, weight: left - cursor });
    segs.push({ who, weight: width });
    cursor = left + width;
  }
  if (cursor < 100) segs.push({ who: null, weight: 100 - cursor });
  for (const t of entry?.touches ?? []) if (t >= lo && t <= now) touches.push(((t - lo) / spanMs) * 100);
  const ms = { agent: 0, you: 0, reviewers: 0 };
  for (const [who, a, b] of entry?.segments ?? []) if (ms[who] !== undefined) ms[who] += Math.max(0, Math.min(b, now) - Math.max(a, lo));
  return { segs, touches, ms };
}

// Share of the time each holder had, over several tickets: {agent, you, reviewers} fractions that sum to 1, or null with no time at all.
export function fleetShare(entries, now, spanMs) {
  const t = { agent: 0, you: 0, reviewers: 0 };
  for (const e of entries) { const { ms } = bandBar(e, now, spanMs); for (const w of WHO) t[w] += ms[w]; }
  const sum = WHO.reduce((n, w) => n + t[w], 0);
  return sum ? { agent: t.agent / sum, you: t.you / sum, reviewers: t.reviewers / sum } : null;
}

// "3d 4h", "5h", "20m" for a duration in ms.
export function span(ms) {
  const m = Math.round(ms / 60000);
  if (m < 60) return m + "m";
  const h = Math.floor(m / 60);
  return h < 48 ? h + "h" : Math.floor(h / 24) + "d " + (h % 24) + "h";
}

// The rows to draw: the listed tickets that have time recorded, in list order, at most `limit`.
export function bandRows(rows, band, limit = 8) {
  const out = [];
  for (const r of rows) {
    const key = r.jira ?? r.ticket, e = key && band?.[key];
    if (e && !out.some((o) => o.key === key)) out.push({ key, row: r, entry: e });
    if (out.length >= limit) break;
  }
  return out;
}
