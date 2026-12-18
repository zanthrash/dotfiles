import test from "node:test";
import assert from "node:assert/strict";
import { checkGate } from "../lib/gate.mjs";

const profileMd = "1. a\n2. b\n";
const good = { ticketMd: "Review 1: clean - x\nReview 2: fixed - y\n", profileMd, result: { status: "proven", fingerprint: "f" }, currentFingerprint: "f" };

test("gate: complete evidence passes", () => assert.deepEqual(checkGate(good), []));
test("gate: missing ticket file, missing review rule, stale or failed proof each block", () => {
  assert.equal(checkGate({ ...good, ticketMd: null }).length, 1);
  assert.match(checkGate({ ...good, ticketMd: "Review 1: clean - x\n" })[0], /rule\(s\) 2/);
  assert.match(checkGate({ ...good, currentFingerprint: "g" })[0], /stale/);
  assert.match(checkGate({ ...good, result: { status: "not-proven", reason: "r" } })[0], /not-proven/);
  assert.match(checkGate({ ...good, result: null })[0], /no proof/);
  assert.deepEqual(checkGate({ ...good, result: { status: "n/a", fingerprint: "f" } }), []);
});
test("gate: no review profile means no review lines required", () => assert.deepEqual(checkGate({ ...good, profileMd: null, ticketMd: "x" }), []));
