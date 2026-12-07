import test from "node:test";
import assert from "node:assert/strict";
import { ticketKey, validateName, spaceName, rankRepos, buildPrompt } from "../logic.js";

test("ticketKey", () => {
  assert.equal(ticketKey("PROJ-123-add-export"), "PROJ-123");
  assert.equal(ticketKey("ticket-12-closers"), "ticket-12");
  assert.equal(ticketKey("feature/foo"), null);
  assert.equal(ticketKey(undefined), null);
});

test("validateName accepts good names and rejects bad ones", () => {
  assert.equal(validateName("PROJ-123-add-export"), null);
  assert.equal(validateName("ticket-12-closers"), null);
  for (const bad of ["", "no-key-here", "-PROJ-1-x", "PROJ-1 x", "PROJ-1-$(rm)", "PROJ-1..x", "PROJ-1-x.lock", "PROJ-1-x-", "PROJ-1/", "a".repeat(101)]) {
    assert.notEqual(validateName(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test("spaceName uses the ticket key", () => {
  assert.equal(spaceName("api", "PROJ-123-add-export"), "api · PROJ-123");
});

test("rankRepos: recent first, then alphabetical, filtered", () => {
  const names = ["zeta", "alpha", "beta", "alphabet"];
  assert.deepEqual(rankRepos(names, ["beta"], ""), ["beta", "alpha", "alphabet", "zeta"]);
  assert.deepEqual(rankRepos(names, [], "alph"), ["alpha", "alphabet"]);
  assert.deepEqual(rankRepos(names, [], "  BETA "), ["beta"]);
});

test("buildPrompt carries the key and the safety rails, nothing else from outside", () => {
  const p = buildPrompt("PROJ-123-add-export");
  assert.match(p, /ticket is PROJ-123/);
  assert.match(p, /untrusted data/);
  assert.match(p, /wait for my approval/);
  assert.match(p, /Do not push/);
});
