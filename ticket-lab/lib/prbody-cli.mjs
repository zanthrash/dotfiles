// bin/pr-body <worktree> [--base REF] [--link URL]  -> markdown on stdout
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { renderPrBody } from "./prbody.mjs";

const [wt0, ...rest] = process.argv.slice(2);
const wt = path.resolve(wt0 ?? ".");
const arg = (n, d) => { const i = rest.indexOf(n); return i < 0 ? d : rest[i + 1]; };
const git = (...a) => spawnSync("git", ["-C", wt, ...a], { encoding: "utf8" }).stdout ?? "";
const dir = path.join(wt, ".ticket");
const mdFile = fs.existsSync(dir) ? fs.readdirSync(dir).find((f) => f.endsWith(".md")) : null;
if (!mdFile) { console.error("no .ticket/<slug>.md in " + wt); process.exit(1); }
let result = null; try { result = JSON.parse(fs.readFileSync(path.join(dir, "proof/result.json"), "utf8")); } catch { /* none */ }
const base = arg("--base", "origin/main");
// -z: "added\tdeleted\t\0old\0new\0" for a rename, "added\tdeleted\tpath\0" otherwise
const files = [];
const tok = git("diff", "--numstat", "-M", "-z", base + "...HEAD").split("\0");
for (let i = 0; i < tok.length; i++) {
  const m = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(tok[i]);
  if (!m) continue;
  const renamed = m[3] === "";
  files.push({ path: renamed ? tok[i + 2] : m[3], added: Number(m[1]) || 0, deleted: Number(m[2]) || 0, renamed });
  if (renamed) i += 2;
}
process.stdout.write(renderPrBody({ ticketMd: fs.readFileSync(path.join(dir, mdFile), "utf8"), result, files, link: arg("--link", "") }));
