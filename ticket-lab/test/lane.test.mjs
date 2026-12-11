import test from "node:test";
import assert from "node:assert/strict";
import { laneOf, parseDiff } from "../lib/lane.mjs";

test("lane: pure move is A, even in a payment path (renames and imports are not logic)", () => {
  const d = "diff --git a/x/PaysafeForm.tsx b/y/PaysafeForm.tsx\n--- a/x\n+++ b/y\n@@\n-import a from \"a\";\n+import a from \"b\";\n";
  assert.equal(laneOf({ risk: "none", files: parseDiff(d) }).lane, "A");
});
test("lane: real logic in a sensitive path is C; declared risk is C; moderate logic is B", () => {
  const f = (path, logic) => [{ path, logic }];
  assert.equal(laneOf({ risk: "none", files: f("libs/payments/charge.ts", 2) }).lane, "C");
  assert.equal(laneOf({ risk: "money", files: f("a.ts", 0) }).lane, "C");
  assert.equal(laneOf({ risk: "none", files: f("a.ts", 31) }).lane, "B");
  assert.equal(laneOf({ risk: "low", files: f("a.ts", 1) }).lane, "B");
  assert.equal(laneOf({ risk: "", files: f("a.ts", 1) }).lane, "B"); // risk not recorded is never A
});
