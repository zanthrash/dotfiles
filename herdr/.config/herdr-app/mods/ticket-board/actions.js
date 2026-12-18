// "Today's actions": what is stuck on other people and who to ask. Pure helpers, no Herdr, no I/O. The board never sends a message: it drafts text you copy.

// "3d 4h", "5h", "20m" for a duration in hours.
export function dur(h) {
  if (h == null) return "";
  if (h < 1) return Math.max(1, Math.round(h * 60)) + "m";
  if (h < 48) return Math.round(h) + "h";
  return Math.floor(h / 24) + "d " + Math.round(h % 24) + "h";
}

const short = (login) => String(login ?? "").replace(/_rba$/, "");

// Hours the ticket has been with reviewers right now (the last segment is theirs and runs up to now), or null.
export function waitingHours(entry, now) {
  const last = [...(entry?.segments ?? [])].sort((a, b) => a[1] - b[1]).pop();
  return last && last[0] === "reviewers" && now - last[2] <= 5 * 60e3 ? (now - last[1]) / 3600e3 : null;
}

// Tickets waiting on reviewers for much longer than usual: past max(24h, 2x the usual wait). Longest first. Rows are the listed rows; band is {KEY: entry}.
export function stuckList(rows, band, usualH, now, limit = 3) {
  const bar = Math.max(24, 2 * (usualH ?? 12));
  return rows
    .filter((r) => r.pr?.state === "OPEN" && !r.pr.isDraft)
    .map((r) => ({ row: r, key: r.jira ?? r.ticket, hours: waitingHours(band?.[r.jira ?? r.ticket], now) }))
    .filter((x) => x.key && x.hours != null && x.hours >= bar)
    .sort((a, b) => b.hours - a.hours)
    .slice(0, limit)
    .map((x) => ({ ...x, usualH: usualH ?? null }));
}

// Who to ask. radar: [{who, reviews, median_h}] fastest first (people with 2+ reviews only). requested: logins and team slugs asked on the PR.
// Returns the people already asked (first 3 and a count of the rest), and the fastest reviewers not yet asked.
export function whoToAsk(requested, radar, limit = 2) {
  const asked = new Set((requested ?? []).map(short));
  return {
    asked: (requested ?? []).slice(0, 3).map(short), more: Math.max(0, (requested ?? []).length - 3),
    askInstead: (radar ?? []).filter((r) => !asked.has(short(r.who)) && r.median_h <= 4).slice(0, limit).map((r) => ({ who: short(r.who), median_h: r.median_h })), // only people who answer within about 4 hours
  };
}

// A short, polite Slack message for the PR, to copy. No name in it (you pick who gets it, see nudgeTo); always the PR link.
export function nudgeText(row, hours) {
  const pr = row.pr ?? {}, link = pr.url ?? "PR #" + pr.number;
  return `Hi! ${pr.title ? '"' + pr.title + '" ' : ""}has been waiting about ${dur(hours)} for review: ${link} . Could you take a look when you get a chance? Thanks!`;
}

// Who to send the nudge to: the person asked on the PR who reviews fastest, else the first person asked, else the fastest reviewer. Team slugs are skipped.
export function nudgeTo(row, radar) {
  const asked = (row.pr?.requested ?? []).filter((n) => !String(n).includes("-")).map(short), fast = (radar ?? []).map((r) => short(r.who));
  return fast.find((f) => asked.includes(f)) ?? asked[0] ?? fast[0] ?? null;
}

// Reviewers worth showing: the fastest few. Never someone with fewer than 2 reviews (one slow review is not a pattern).
export const fastest = (radar, limit = 4) => (radar ?? []).filter((r) => r.reviews >= 2).slice(0, limit).map((r) => ({ who: short(r.who), median_h: r.median_h, reviews: r.reviews }));
