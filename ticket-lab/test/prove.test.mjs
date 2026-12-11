import test from "node:test";
import assert from "node:assert/strict";
import { parseProfile, classify, judgeRoute, summarize, routeSpec } from "../lib/prove.mjs";
import { renderPrBody, reviewOrder } from "../lib/prbody.mjs";

const ok = { finalUrl: "http://localhost:3000/make-a-payment", status: 200, pageErrors: [], consoleErrors: [] };

test("profile block parses, comments skipped", () => {
  const p = parseProfile("x\n```prove\n# note\nstart: npm run start:qa\nroutes: /a, /b\n```\n");
  assert.deepEqual(p, { start: "npm run start:qa", routes: "/a, /b" });
  assert.deepEqual(parseProfile("nothing"), {});
});

test("a route bounced to login is not proven", () => {
  assert.equal(judgeRoute({ ...ok, finalUrl: "https://qa.auth0.com/u/login" }).ok, false);
  assert.equal(judgeRoute({ ...ok, status: 404 }).ok, false);
  assert.equal(judgeRoute({ ...ok, pageErrors: ["boom"] }).ok, false);
  assert.equal(judgeRoute({ ...ok, expectMissing: "Pay now" }).ok, false);
  assert.equal(judgeRoute(null).ok, false);
  assert.equal(judgeRoute(ok).ok, true);
});

test("summary: proven only when every route is ok; server started alone is never a pass", () => {
  const at = (p) => ({ ...ok, finalUrl: "http://localhost:3000" + p });
  assert.equal(summarize({ routes: ["/a"], routeData: [at("/a")], output: "" }).status, "proven");
  assert.equal(summarize({ routes: ["/a", "/b"], routeData: [at("/a"), null], output: "" }).status, "not-proven");
  assert.equal(summarize({ routes: ["/a"], routeData: [at("/elsewhere")], output: "" }).status, "not-proven"); // redirected away: page never rendered
  const err = { ...at("/a"), pageErrors: ["boom"] };
  assert.equal(summarize({ routes: ["/a"], routeData: [err], output: "", known: ["boom"] }).status, "proven"); // main already has it
  assert.equal(summarize({ routes: ["/a"], routeData: [err], output: "" }).status, "not-proven");
  assert.equal(summarize({ routes: ["/a"], routeData: [], failure: "app not listening", output: "" }).reason, "app not listening");
});

test("known failures get an actionable reason", () => {
  assert.match(classify("Error: E2E_LOGIN_PASSWORD is missing"), /localenv_generator/);
  assert.match(classify("kubectl: Unable to connect to the server"), /rbctl login/);
  assert.equal(classify("something else"), null);
});

test("generated spec carries routes and expectations", () => {
  const s = routeSpec({ routes: ["/a"], expects: { "/a": "Pay" }, outDir: "/o" });
  assert.match(s, /const ROUTES: string\[\] = \["\/a"\]/);
  assert.match(s, /"\/a":"Pay"/);
});

test("pr body: honest proof line, review order puts real edits before renames", () => {
  const files = [{ path: "r.svg", added: 0, deleted: 0, renamed: true }, { path: "a.ts", added: 3, deleted: 1, renamed: false }];
  assert.deepEqual(reviewOrder(files).map((f) => f.path), ["a.ts", "r.svg"]);
  const md = "# EMFTD-9 Move X\nRef: Jira. Intent: pure move.\n\n## Criteria\n1. gone\n\n## Risk: none. Rollback: revert.\n## Ships alone: yes\n";
  const bad = renderPrBody({ ticketMd: md, result: { status: "not-proven", reason: "login failed", routes: [] }, files, link: "https://j/browse/EMFTD-9" });
  assert.match(bad, /\*\*NOT PROVEN:\*\* login failed/);
  assert.match(bad, /Ticket: https:\/\/j\/browse\/EMFTD-9/);
  assert.match(bad, /1\. \x60a\.ts\x60 \(\+3 -1\)/);
  assert.match(renderPrBody({ ticketMd: md, result: null, files }), /no proof run recorded/);
});
