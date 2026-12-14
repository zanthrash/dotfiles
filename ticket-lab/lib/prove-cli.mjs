// bin/prove <worktree> [--routes /a,/b] [--expect /a=text] [--preflight]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { carryProof, markNotApplicable, parseProfile, preflight, prove, repoRoot } from "./prove.mjs";

const [wt0, ...rest] = process.argv.slice(2);
if (!wt0) { console.error("usage: prove <worktree> --routes /a,/b [--expect /a=text] [--baseline main-result.json] [--login-as fixtures/seller-navigation:userWithConsignments] [--preflight] [--carry]"); process.exit(2); }
const wt = path.resolve(wt0);
const arg = (n) => { const i = rest.indexOf(n); return i < 0 ? null : rest[i + 1]; };
const profFile = path.join(os.homedir(), ".config/ticket-lab/repos", path.basename(repoRoot(wt)) + ".md");
const profile = fs.existsSync(profFile) ? parseProfile(fs.readFileSync(profFile, "utf8")) : {};

if (rest.includes("--preflight")) {
  const checks = preflight({ wt, profile });
  for (const c of checks) console.log((c.ok ? "ok       " : "MISSING  ") + c.name + (c.ok ? "" : "\n         fix: " + c.fix));
  process.exit(checks.every((c) => c.ok) ? 0 : 1);
}
if (rest.includes("--carry")) { const c = carryProof(wt); console.log(c.ok ? "CARRIED: " + c.why : "NOT CARRIED: " + c.why); process.exit(c.ok ? 0 : 1); }
if (arg("--na")) { // no screen consumes the changed code: say so, with the reason, on the record
  const r = markNotApplicable(wt, arg("--na"));
  console.log("N/A recorded: " + r.reason);
  process.exit(0);
}
const routes = (arg("--routes") ?? profile.routes ?? "/").split(",").map((s) => s.trim()).filter(Boolean);
const expects = Object.fromEntries(rest.flatMap((a, i) => (a === "--expect" ? [rest[i + 1].split(/=(.*)/s).slice(0, 2)] : [])));
// --baseline <result.json from a run on main>: page errors main already shows are ignored. Copy the file first: prove wipes .ticket/proof.
const bf = arg("--baseline");
const known = bf ? [...new Set(JSON.parse(fs.readFileSync(bf, "utf8")).routes.flatMap((x) => x.pageErrors ?? []))] : [];
const r = await prove({ wt, routes, expects, known, loginAs: arg("--login-as"), profile });
console.log(r.status === "proven" ? "PROVEN in the real app" : "NOT PROVEN: " + r.reason);
for (const x of r.routes) console.log("  " + (x.ok ? "ok " : "BAD") + " " + x.route + "  " + (x.status ?? "-") + "  " + (x.ok ? x.finalUrl ?? "" : x.why));
console.log("evidence: " + path.join(wt, ".ticket/proof"));
process.exit(r.status === "proven" ? 0 : 1);
