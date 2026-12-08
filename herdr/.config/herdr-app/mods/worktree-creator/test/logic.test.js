import test from "node:test";
import assert from "node:assert/strict";
import { parseNode, parseRoots, DEFAULT_ROOTS, expandHome, abbreviateHome, fuzzyScore, rankRepos, baseRows, quickNameProblem } from "../logic.js";

test("parseRoots: file content or defaults when missing/broken", () => {
  assert.deepEqual(parseRoots('{"roots":["~/a","~/b"]}'), ["~/a", "~/b"]);
  assert.deepEqual(parseRoots('["~/a"]'), ["~/a"]);
  for (const bad of ["", "nope", "{}", '{"roots":[]}', '{"roots":[1]}']) assert.deepEqual(parseRoots(bad), DEFAULT_ROOTS);
});

test("parseNode: optional node path", () => {
  assert.equal(parseNode('{"node":"/opt/n/bin/node"}'), "/opt/n/bin/node");
  for (const none of ["", "x", "{}", '{"node":3}', '["~/a"]']) assert.equal(parseNode(none), null);
});

test("home expansion and abbreviation", () => {
  assert.equal(expandHome("~/play", "/Users/z"), "/Users/z/play");
  assert.equal(abbreviateHome("/Users/z/play/x", "/Users/z"), "~/play/x");
  assert.equal(abbreviateHome("/opt/x", "/Users/z"), "/opt/x");
  assert.equal(abbreviateHome("/Users/zz/x", "/Users/z"), "/Users/zz/x");
});

test("fuzzyScore: subsequence only; tighter and earlier wins", () => {
  assert.equal(fuzzyScore("xyz", "abc"), -1);
  assert.ok(fuzzyScore("mpc", "meat-proxy-cli") >= 0);
  assert.ok(fuzzyScore("meat", "meat-proxy") < fuzzyScore("meat", "a-m-e-a-t"));
  assert.equal(fuzzyScore("", "anything"), 0);
});

test("rankRepos: filter matches the full path; recent first when unfiltered", () => {
  const repos = [{ path: "/h/work/a" }, { path: "/h/play/b" }, { path: "/h/spike/c" }];
  assert.deepEqual(rankRepos(repos, ["/h/spike/c"], "").map((r) => r.path), ["/h/spike/c", "/h/play/b", "/h/work/a"]);
  assert.deepEqual(rankRepos(repos, [], "play").map((r) => r.path), ["/h/play/b"]);
});

test("baseRows: default first, fuzzy filter, typed fallback", () => {
  const bs = [{ name: "feat-x", ref: "feat-x" }, { name: "main", ref: "main" }, { name: "release/1", ref: "origin/release/1" }];
  assert.deepEqual(baseRows(bs, "main", "").map((b) => b.name), ["main", "feat-x", "release/1"]);
  assert.deepEqual(baseRows(bs, "main", "rel").map((b) => b.name), ["release/1"]);
  const t = baseRows(bs, "main", "v2-new");
  assert.equal(t.length, 1); assert.equal(t[0].kind, "typed"); assert.equal(t[0].ref, "v2-new");
});

test("quickNameProblem: valid branch names pass, no ticket key required", () => {
  for (const ok of ["scratch", "PROJ-123-x", "ticket-10-a", "feat/x"]) assert.equal(quickNameProblem(ok), null, ok);
  for (const bad of ["", "a b", "-x", "a..b", "x.lock", "x/", "a:b", "x".repeat(101)]) assert.ok(quickNameProblem(bad), bad);
});
