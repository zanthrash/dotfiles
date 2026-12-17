import { test } from "node:test";
import assert from "node:assert/strict";
import { prSummary, sendPlan, sortThreads, threadNeed } from "../threads.js";

const T = [
  { id: "a", state: "answered", path: "r.md", line: 1 },
  { id: "n", state: "new", path: "n.ts", line: 2 },
  { id: "m", state: "needs-fix", path: "m.ts", line: 3, reply: "will fix" },
  { id: "d", state: "drafted", path: "d.ts", line: 4, reply: "keeping it" },
  { id: "f", state: "fix-ready", path: "f.ts", line: 5, reply: "fixed", fix: { sha: "abc1234" } },
  { id: "x", state: "weird", path: "x.ts", line: 6 },
];

test("threads: fix and reply go together, locked threads send nothing, unknown states dropped, row need is first unlocked", () => {
  const by = Object.fromEntries(T.map((t) => [t.id, t]));
  assert.deepEqual(sendPlan(by.f), ["push abc1234 (fast-forward)", "post reply with link to abc1234"]);
  assert.deepEqual(sendPlan(by.d), ["post reply"]);
  for (const id of ["m", "n", "a"]) assert.deepEqual(sendPlan(by[id]), []);
  assert.deepEqual(sortThreads(T).map((t) => t.id), ["f", "d", "m", "n", "a"]);
  assert.equal(prSummary(T).line, "1 fix ready  ·  1 reply ready  ·  1 needs fix  ·  1 new");
  assert.equal(threadNeed(T).kind, "FIX READY");
  assert.equal(threadNeed(T).key, "t"); // Enter stays "go to space"; t goes into threads
  assert.equal(threadNeed([by.m, by.n, by.a]).key, "b"); // only new threads: b drafts them
  assert.equal(threadNeed([by.m, by.a]), null); // nothing ready or new: the row keeps its old COMMENTS need
});
