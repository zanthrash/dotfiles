// bin/gate <worktree>: refuse to push until the evidence is on record. Prints one problem per line; exit 1 when any.
// Ticket file line format: "Review 3: clean - no flag involved" or "Review 3: fixed - wrapped in flag X". One line per profile rule.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fingerprint, repoRoot } from "./prove.mjs";

export function checkGate({ ticketMd, profileMd, result, currentFingerprint }) {
  const problems = [];
  if (ticketMd == null) return ["no ticket file: save the plan as .ticket/<slug>.md"];
  const rules = profileMd ? [...profileMd.matchAll(/^(\d+)\. /gm)].map((m) => m[1]) : [];
  const done = new Set([...ticketMd.matchAll(/^Review (\d+): (clean|fixed)\b/gm)].map((m) => m[1]));
  const missing = rules.filter((n) => !done.has(n));
  if (missing.length) problems.push("self-review missing for rule(s) " + missing.join(", ") + ' (line format: "Review N: clean|fixed - note")');
  if (!result) problems.push("no proof: run bin/prove (or --na with a reason)");
  else if (!["proven", "n/a"].includes(result.status)) problems.push("proof is " + result.status + ": " + (result.reason || "no reason"));
  else if (result.fingerprint !== currentFingerprint) problems.push("proof is stale: code changed after it ran");
  return problems;
}

export function gate(wt) {
  const read = (p) => { try { return fs.readFileSync(p, "utf8"); } catch { return null; } };
  const dir = path.join(wt, ".ticket");
  const tf = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.endsWith(".md") && !["notes.md", "pr-body.md"].includes(f)) : null;
  const prof = path.join(os.homedir(), ".config/ticket-lab/repos", path.basename(repoRoot(wt)) + "-review.md");
  const result = read(path.join(dir, "proof/result.json"));
  return checkGate({
    ticketMd: tf ? read(path.join(dir, tf)) : null,
    profileMd: read(prof),
    result: result ? JSON.parse(result) : null,
    currentFingerprint: fingerprint(wt),
  });
}
