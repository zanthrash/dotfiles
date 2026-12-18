// prove: run the real app and drive the touched routes logged in, using the repo's own Playwright login setup.
// Result contract (.ticket/proof/result.json): {status: "proven"|"not-proven", reason, routes:[{route, finalUrl, status, pageErrors, consoleErrors, screenshot, ok, why}]}.
// Never falls back to "server started" as a pass. Credentials: none here. The repo's login setup reads .env.local.qa (./localenv_generator.sh).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";

// ---- pure ----
// The profile's fenced block:  ```prove \n key: value ... ```
export function parseProfile(text) {
  const m = /```prove\n([\s\S]*?)```/.exec(text ?? "");
  const out = {};
  for (const line of (m?.[1] ?? "").split("\n")) {
    const kv = /^\s*([a-z_]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (kv && !line.trim().startsWith("#")) out[kv[1]] = kv[2];
  }
  return out;
}

const RULES = [
  [/E2E_LOGIN_PASSWORD|password is missing|invalid_grant|Wrong email or password/i, "test-account login failed: run ./localenv_generator.sh in the main checkout"],
  [/Executable doesn't exist|npx playwright install/i, "playwright browser missing: run npx playwright install chromium"],
  [/ECONNREFUSED[^\n]*:3000|net::ERR_CONNECTION_REFUSED/i, "app not reachable on :3000"],
  [/rbctl|kubectl[^\n]*(Unauthorized|expired|login)|Unable to connect to the server|No valid id-token|cannot refresh without refresh-token/i, "cluster session missing or expired: rbctl login --env nonprod"],
];
export const classify = (text) => RULES.find(([re]) => re.test(text ?? ""))?.[1] ?? null;

const LOGIN_URL = /\/(login|authorize|u\/login)\b|auth0\.com/i;
export function judgeRoute(d, known = [], route = null) {
  if (!d) return { ok: false, why: "route test did not finish" };
  if (LOGIN_URL.test(d.finalUrl ?? "")) return { ok: false, why: "redirected to login (not authenticated)" };
  if (d.status == null || d.status >= 400) return { ok: false, why: "HTTP " + d.status + (d.status === 404 ? " (no page here, or this machine lacks the data it needs: check the same URL on main before dropping the route)" : "") };
  if (route && d.finalUrl) { // sent somewhere else: the page under test never rendered (e.g. account lacks access)
    const to = new URL(d.finalUrl).pathname.replace(/\/$/, ""), want = route.split("?")[0].replace(/\/$/, "");
    if (to !== want) return { ok: false, why: "redirected to " + to + ", so " + want + " never rendered (account lacks access?)" };
  }
  const fresh = (d.pageErrors ?? []).filter((e) => !known.includes(e)); // errors main already has are not this change's
  if (fresh.length) return { ok: false, why: "uncaught page error: " + fresh[0] };
  if (d.expectMissing) return { ok: false, why: "expected text not visible: " + d.expectMissing };
  return { ok: true, why: "" };
}

// failure: a reason string when something before the browser run failed; routeData: one entry (or null) per route.
export function summarize({ routes, routeData, failure, output, known = [] }) {
  const rows = routes.map((r, i) => ({ route: r, ...(routeData[i] ?? {}), ...judgeRoute(routeData[i], known, r) }));
  if (failure) return { status: "not-proven", reason: failure, routes: rows };
  const bad = rows.find((r) => !r.ok);
  if (bad) return { status: "not-proven", reason: classify(output) ?? bad.route + ": " + bad.why, routes: rows };
  return { status: "proven", reason: "", routes: rows };
}

export const LOGIN_AS = /^[\w./-]+:\w+$/; // "fixtures/seller-navigation:userWithConsignments": a repo fixture with emailMap + password
export const routeSpec = ({ routes, expects = {}, outDir, loginAs = null }) => {
  if (loginAs && !LOGIN_AS.test(loginAs)) throw new Error("bad --login-as: " + loginAs);
  const [loginMod, loginName] = loginAs ? loginAs.split(":") : [];
  return String.raw`import { test } from "../fixtures/test";${loginAs ? `
import { customSignIn_selectRegionLanguageAndUpdateStorageState } from "./setup/custom-log-in-setup";
import { ${loginName} as LOGIN } from "../${loginMod}";` : ""}
import { expect } from "@playwright/test";
import { isBlockedAdTagUrl } from "../../playwright.config";
import fs from "fs";
import path from "path";
const ROUTES: string[] = ${JSON.stringify(routes)};
const EXPECTS: Record<string, string> = ${JSON.stringify(expects)};
const OUT = ${JSON.stringify(outDir)};
test.describe("ticket proof @local", () => {
  ROUTES.forEach((route, i) => {
    test("route " + route, async ({ page }) => {
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error" && !isBlockedAdTagUrl(m.location().url)) consoleErrors.push(m.text().slice(0, 300)); });
      page.on("pageerror", (e) => pageErrors.push(String(e).slice(0, 300)));
      let status: number | null = null; let expectMissing: string | null = null;
      try {${loginAs ? `
        await customSignIn_selectRegionLanguageAndUpdateStorageState(page, LOGIN.emailMap, LOGIN.password, test.info().project.name);` : ""}
        const resp = await page.goto(route, { waitUntil: "domcontentloaded" });
        status = resp ? resp.status() : null;
        await page.waitForLoadState("load").catch(() => {});
        if (EXPECTS[route]) {
          try { await expect(page.getByText(EXPECTS[route]).first()).toBeVisible({ timeout: 20000 }); }
          catch { expectMissing = EXPECTS[route]; }
        }
        // a 200 on a spinner proves nothing: the changed UI never rendered
        if (!expectMissing) {
          const spin = page.locator('[role="progressbar"]:visible').first();
          try { await expect(spin).toBeHidden({ timeout: 20000 }); }
          catch { expectMissing = "the page finished loading (a spinner is still showing)"; }
        }
      } finally {
        const screenshot = path.join(OUT, "route-" + i + ".png");
        await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {});
        const links = await page.$$eval("a[href]", (as) => [...new Set(as.map((a) => a.getAttribute("href") ?? ""))].slice(0, 300)).catch(() => []);
        fs.writeFileSync(path.join(OUT, "route-" + i + ".json"), JSON.stringify({ finalUrl: page.url(), status, pageErrors, consoleErrors, screenshot, expectMissing, links }));
      }
    });
  });
});
`;
};

// ---- impure ----
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", ...opts });
const portOpen = (port) => new Promise((res) => { const s = net.connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); res(true); }); s.once("error", () => res(false)); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Identity of the code a proof ran against: HEAD plus the uncommitted diff (bin/board recomputes it the same way).
export function fingerprint(wt) {
  const head = sh("git", ["-C", wt, "rev-parse", "HEAD"]).stdout.trim();
  const diff = spawnSync("git", ["-C", wt, "diff", "HEAD"], { maxBuffer: 1 << 28 }).stdout ?? Buffer.alloc(0);
  return createHash("sha1").update(Buffer.concat([Buffer.from(head + "\n"), diff])).digest("hex");
}

const headOf = (wt) => sh("git", ["-C", wt, "rev-parse", "HEAD"]).stdout.trim();
export const DOCS_ONLY = /(^|\/)docs\/|\.(md|mdx|txt)$/i;
// A proof stays true when only docs changed since it ran: re-stamp it to the current code and say so. Anything else stays stale.
export function carryProof(wt) {
  const f = path.join(wt, ".ticket", "proof", "result.json");
  let r; try { r = JSON.parse(fs.readFileSync(f, "utf8")); } catch { return { ok: false, why: "no proof to carry" }; }
  if (!["proven", "n/a"].includes(r.status)) return { ok: false, why: "proof is " + r.status };
  if (!r.head) return { ok: false, why: "proof has no head recorded: rerun prove" };
  if (r.fingerprint === fingerprint(wt)) return { ok: true, why: "already current" };
  const files = [...sh("git", ["-C", wt, "diff", "--name-only", r.head, "HEAD"]).stdout.split("\n"), ...sh("git", ["-C", wt, "diff", "--name-only", "HEAD"]).stdout.split("\n")].filter(Boolean);
  const code = files.filter((x) => !DOCS_ONLY.test(x));
  if (code.length) return { ok: false, why: "code changed since the proof: " + code.slice(0, 3).join(", ") };
  r.carried = [...(r.carried ?? []), { from: r.head, files }];
  r.fingerprint = fingerprint(wt); r.head = headOf(wt);
  fs.writeFileSync(f, JSON.stringify(r, null, 1));
  return { ok: true, why: "docs only (" + files.length + " file(s)): proof carried" };
}

export function markNotApplicable(wt, reason) {
  const out = path.join(wt, ".ticket", "proof"); fs.mkdirSync(out, { recursive: true });
  const r = { status: "n/a", reason, routes: [], fingerprint: fingerprint(wt), head: headOf(wt) };
  fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(r, null, 1));
  return r;
}

export function repoRoot(wt) {
  const common = sh("git", ["-C", wt, "rev-parse", "--path-format=absolute", "--git-common-dir"]).stdout.trim();
  return path.dirname(common);
}

// One check per thing that makes a proof meaningless. fix is what the user runs.
// node_modules is fine when the lockfile equals main's (copied from main), or when npm installed after the lockfile last changed.
// A branch behind main has an older lockfile than the main checkout; that alone is not drift.
export function lockFresh({ sameAsMain, installedAt, lockAt }) {
  if (sameAsMain) return { ok: true, why: "same as main" };
  if (installedAt != null && lockAt != null && installedAt >= lockAt) return { ok: true, why: "installed after the lockfile last changed" };
  return { ok: false, why: "lockfile differs from main and node_modules was not installed after it changed" };
}

export function preflight({ wt, profile }) {
  const root = repoRoot(wt);
  const checks = [];
  const add = (name, ok, detail, fix) => checks.push({ name, ok, detail, fix: ok ? "" : fix });
  const want = fs.existsSync(path.join(wt, ".nvmrc")) ? fs.readFileSync(path.join(wt, ".nvmrc"), "utf8").trim().replace(/^v/, "") : null;
  const fnm = sh("fnm", ["list"]).stdout ?? "";
  add("node " + (want ?? "?"), !want || fnm.includes("v" + want), want ? "fnm has " + want : "no .nvmrc", "fnm install " + want);
  // Ignored env files are copied into a worktree once, at creation, and go stale (EMFTD-126: LOCALIZATION_DOMAIN=uat crashed the app).
  // Refresh each from the main checkout when the main one is newer.
  const envName = profile.env_file ?? ".env.local.qa";
  const synced = [];
  for (const f of new Set([envName, ...(profile.env_sync ?? "").split(",").map((s) => s.trim()).filter(Boolean)])) {
    const here = path.join(wt, f), main = path.join(root, f);
    if (fs.existsSync(main) && (!fs.existsSync(here) || fs.statSync(main).mtimeMs > fs.statSync(here).mtimeMs)) { fs.copyFileSync(main, here); synced.push(f); }
  }
  const envHere = path.join(wt, envName);
  add(envName + (synced.length ? " (refreshed from main: " + synced.join(", ") + ")" : ""), fs.existsSync(envHere), "test-account and Auth0 settings", "cd " + root + " && ./localenv_generator.sh   (Vault SSO, once)");
  const lock = sh("diff", ["-q", path.join(wt, "package-lock.json"), path.join(root, "package-lock.json")]);
  const mt = (p) => { try { return fs.statSync(p).mtimeMs; } catch { return null; } };
  const fresh = lockFresh({ sameAsMain: lock.status === 0, installedAt: mt(path.join(wt, "node_modules/.package-lock.json")), lockAt: mt(path.join(wt, "package-lock.json")) });
  add("node_modules match the lockfile", fresh.ok, fresh.why, "cd " + wt + " && npm ci");
  return checks;
}

const LOCK = path.join(os.homedir(), ".local/state/ticket-lab/prove.lock");
async function takeLock(maxWaitMs) {
  fs.mkdirSync(path.dirname(LOCK), { recursive: true });
  const t0 = Date.now();
  for (;;) {
    try { fs.mkdirSync(LOCK); fs.writeFileSync(path.join(LOCK, "pid"), String(process.pid)); return true; } catch { /* held */ }
    const pid = Number(fs.readFileSync(path.join(LOCK, "pid"), "utf8") || 0);
    let alive = false; try { process.kill(pid, 0); alive = true; } catch { /* dead */ }
    if (!alive) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; }
    if (Date.now() - t0 > maxWaitMs) return false;
    await sleep(5000);
  }
}

export async function prove({ wt, routes, expects = {}, known = [], loginAs = null, profile, readyTimeoutMs = 240000, lockWaitMs = 20 * 60000 }) {
  const out = path.join(wt, ".ticket", "proof");
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const write = (r) => { r = { ...r, fingerprint: fingerprint(wt), head: headOf(wt) }; fs.writeFileSync(path.join(out, "result.json"), JSON.stringify(r, null, 1)); return r; };
  const fail = (reason) => write(summarize({ routes, routeData: [], failure: reason, output: "" }));

  const bad = preflight({ wt, profile }).filter((c) => !c.ok);
  if (bad.length) return fail("preflight: " + bad.map((c) => c.name + " (" + c.fix + ")").join("; "));
  if (!(await takeLock(lockWaitMs))) return fail("another proof run holds the machine lock (port 3000)");
  const base = profile.base_url ?? "http://localhost:3000", port = Number(new URL(base).port || 3000);
  const node = fs.existsSync(path.join(wt, ".nvmrc")) ? fs.readFileSync(path.join(wt, ".nvmrc"), "utf8").trim().replace(/^v/, "") : null;
  const wrap = (cmd) => (node ? ["fnm", "exec", "--using=" + node, "sh", "-c", cmd] : ["sh", "-c", cmd]);
  let server = null;
  const logFile = path.join(out, "server.log");
  try {
    if (await portOpen(port)) return fail("port " + port + " already in use by something prove did not start");
    const [c, ...a] = wrap(profile.start ?? "npm run start:qa");
    server = spawn(c, a, { cwd: wt, detached: true, stdio: ["ignore", fs.openSync(logFile, "w"), fs.openSync(logFile, "a")] });
    let exited = false; server.once("exit", () => { exited = true; });
    const t0 = Date.now();
    while (!(await portOpen(port))) {
      if (exited) return fail(classify(fs.readFileSync(logFile, "utf8")) ?? "app exited before listening: see .ticket/proof/server.log");
      if (Date.now() - t0 > readyTimeoutMs) return fail(classify(fs.readFileSync(logFile, "utf8")) ?? "app not listening on :" + port + " after " + readyTimeoutMs / 1000 + "s");
      await sleep(2000);
    }
    // Next dev compiles a page on its first request (minutes for "/"); the repo's setup gives goto 15s. Compile first.
    for (const p of ["/", ...routes]) {
      try { await fetch(base + p, { redirect: "follow", signal: AbortSignal.timeout(300000) }); } catch { /* the test reports it */ }
    }
    const specRel = "playwright/tests/zz-ticket-proof.spec.ts", specAbs = path.join(wt, specRel);
    const ex = sh("git", ["-C", wt, "rev-parse", "--git-path", "info/exclude"]).stdout.trim();
    const exAbs = path.isAbsolute(ex) ? ex : path.join(wt, ex);
    if (!fs.readFileSync(exAbs, "utf8").includes(specRel)) fs.appendFileSync(exAbs, "\n" + specRel + "\n.ticket/\n");
    fs.writeFileSync(specAbs, routeSpec({ routes, expects, outDir: out, loginAs }));
    let output;
    try {
      const [pc, ...pa] = wrap("npx playwright test " + specRel + " --project=" + (profile.project ?? "desktop-chrome") + " --reporter=line --retries=0");
      const r = spawnSync(pc, pa, { cwd: wt, encoding: "utf8", env: { ...process.env, ENV: profile.env ?? "local-qa" }, timeout: 15 * 60000 });
      output = (r.stdout ?? "") + (r.stderr ?? "");
      fs.writeFileSync(path.join(out, "playwright.log"), output);
    } finally { fs.rmSync(specAbs, { force: true }); }
    const routeData = routes.map((_, i) => { try { return JSON.parse(fs.readFileSync(path.join(out, "route-" + i + ".json"), "utf8")); } catch { return null; } });
    return write({ ...summarize({ routes, routeData, failure: null, output, known }), baselineErrorsIgnored: known });
  } finally {
    if (server?.pid) { try { process.kill(-server.pid, "SIGTERM"); } catch { /* gone */ } }
    fs.rmSync(LOCK, { recursive: true, force: true });
  }
}
