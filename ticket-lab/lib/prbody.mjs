// Review packet: the PR body, built from .ticket/<slug>.md, .ticket/proof/result.json and the diff. Pure.
const section = (md, re) => { const m = new RegExp("^## " + re + "[^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))", "mi").exec(md); return m ? m[1].trim() : ""; };
const oneLine = (md, re) => { const m = new RegExp("^## " + re + "[^:\\n]*:?\\s*(.*)$", "mi").exec(md); return m ? m[1].trim() : ""; };

// files: [{path, added, deleted, renamed}] -> the order a reviewer should read them: real edits first (biggest first), pure renames last.
export const reviewOrder = (files) => [...files].sort((a, b) => (a.renamed && !a.added && !a.deleted) - (b.renamed && !b.added && !b.deleted) || b.added + b.deleted - (a.added + a.deleted));

export function renderPrBody({ ticketMd, result, files = [], link = "" }) {
  const title = (/^# (.+)$/m.exec(ticketMd) ?? [, ""])[1];
  const intent = (/Intent:\s*(.+)/.exec(ticketMd) ?? [, title])[1];
  const proof = !result ? "**NOT PROVEN:** no proof run recorded."
    : result.status === "n/a" ? "**Not run in the app:** " + result.reason
    : result.status === "proven" ? "**Proven in the real app** (logged in, local shell, QA services)."
    : "**NOT PROVEN:** " + result.reason;
  const rows = (result?.routes ?? []).map((r) => "| " + r.route + " | " + (r.status ?? "-") + " | " + (r.ok ? "ok" : r.why) + " | " + (r.pageErrors?.length ?? 0) + " | " + (r.consoleErrors?.length ?? 0) + " |");
  const table = rows.length ? "\n\n| route | HTTP | result | page errors | console errors |\n|---|---|---|---|---|\n" + rows.join("\n") + "\n\nScreenshots and traces stay local in `.ticket/proof/` (QA data may be visible)." : "";
  const order = reviewOrder(files).map((f, i) => (i + 1) + ". `" + f.path + "`" + (f.renamed && !f.added && !f.deleted ? " (pure rename)" : " (+" + f.added + " -" + f.deleted + ")")).join("\n");
  const parts = [
    "## Why\n" + intent + (link ? "\n\nTicket: " + link : ""),
    "## Acceptance criteria\n" + (section(ticketMd, "Criteria") || "_none recorded_"),
    "## Proof\n" + proof + table,
    "## Risk and rollout\n" + (oneLine(ticketMd, "Risk") || "_not recorded_") + "\n\nShips alone: " + (oneLine(ticketMd, "Ships alone") || "_not recorded_"),
    "## Review in this order\n" + (order || "_no files_"),
  ];
  return parts.join("\n\n") + "\n";
}
