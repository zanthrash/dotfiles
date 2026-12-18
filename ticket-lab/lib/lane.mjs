// bin/lane <worktree> [--base origin/main]: lane A (pure move), B (small logic change), C (sensitive: plan + push need the user).
// The lane comes from the diff, not only from the risk class the agent wrote about itself. Prints "A|B|C reason".
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const RISKY = new Set(["migration", "auth", "money", "security", "high"]);
// ponytail: path words are a heuristic; add paths here when a sensitive area slips through as A or B
const WORDS = "auth|login|session|token|payments?|paysafe|deposits?|invoices?|checkout|bidding|migrations?|secrets?|helm|deploy";
export const SENSITIVE = new RegExp("(^|/)(" + WORDS + "|\\.circleci|\\.github)(/|[-_.]|$)|\\.sql$|(^|/)(package\\.json|package-lock\\.json)$", "i");
export const SENSITIVE_TITLE = new RegExp("\\b(" + WORDS + ")\\b", "i"); // same areas, matched in ticket titles
const NOT_LOGIC = /^\s*(import\b|export\b.*\bfrom\b|\} from\b|\/\/|\/\*|\*|$)/; // ponytail: multi-line import members count as logic, so those repoints land in B
const A_MAX_LOGIC = 30;

export function laneOf({ risk, files }) {
  const hot = files.filter((f) => SENSITIVE.test(f.path) && f.logic > 0).map((f) => f.path);
  if (RISKY.has(risk)) return { lane: "C", reason: "risk class is " + risk };
  if (hot.length) return { lane: "C", reason: "logic changed in a sensitive path: " + hot[0] };
  const logic = files.reduce((n, f) => n + f.logic, 0);
  if (risk === "none" && logic <= A_MAX_LOGIC) return { lane: "A", reason: logic + " changed logic line(s), no sensitive path" };
  return { lane: "B", reason: risk !== "none" ? "risk class is " + (risk || "not recorded") : logic + " changed logic lines (A allows " + A_MAX_LOGIC + ")" };
}

export function parseDiff(text) {
  const files = []; let cur = null;
  for (const l of text.split("\n")) {
    if (l.startsWith("diff --git ")) { cur = { path: l.split(" b/").pop(), logic: 0 }; files.push(cur); }
    else if (cur && (l.startsWith("+") || l.startsWith("-")) && !l.startsWith("+++") && !l.startsWith("---") && !NOT_LOGIC.test(l.slice(1))) cur.logic++;
  }
  return files;
}

export function lane(wt, base = "origin/main") {
  // merge-base, not the base tip: a branch that is behind main must not be charged for main's newer commits
  const mb = spawnSync("git", ["-C", wt, "merge-base", base, "HEAD"], { encoding: "utf8" }).stdout.trim() || base;
  const d = spawnSync("git", ["-C", wt, "diff", "-M", "-U0", mb], { encoding: "utf8", maxBuffer: 1 << 28 }).stdout ?? "";
  const dir = path.join(wt, ".ticket");
  const tf = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.endsWith(".md") && !["notes.md", "pr-body.md"].includes(f)) : null;
  const risk = tf ? (/^#+\s*Risk:\s*(\w+)/im.exec(fs.readFileSync(path.join(dir, tf), "utf8"))?.[1] ?? "").toLowerCase() : "";
  return laneOf({ risk, files: parseDiff(d) });
}
