import test from "node:test";
import assert from "node:assert/strict";
import { plan, summary, summaryItems } from "../lib/conductor.mjs";

const t = (id, extra = {}) => ({ id, slug: id + "-x", title: "Move " + id, state: "ready", ...extra });
const sets = (...rows) => [{ repo_path: "/r", rows }];

test("plan: starts up to cap, in order, and says why the rest wait", () => {
  const p = plan({ config: { cap: 2 }, board: [], readySets: sets(t("A"), t("B"), t("C")) });
  assert.deepEqual(p.start.map((x) => x.id), ["A", "B"]);
  assert.deepEqual(p.skipped, [{ id: "C", why: "over the cap (2)" }]);
  assert.equal(p.start[0].base, "origin/main");
});
test("plan: default cap is 3 and stackable tickets branch from their blocker", () => {
  const p = plan({ config: {}, board: [], readySets: sets(t("A"), t("B", { state: "stackable", on: "A-x" }), t("C"), t("D")) });
  assert.equal(p.start.length, 3);
  assert.equal(p.start[1].base, "A-x");
});
test("plan: sensitive titles, waiting tickets and review backlog hold it back", () => {
  assert.equal(plan({ config: {}, board: [], readySets: sets(t("A", { title: "Move payment form" })) }).skipped[0].id, "A");
  const wait = [1, 2, 3].map(() => ({ card: { type: "decision" }, pr: null }));
  assert.match(plan({ config: {}, board: wait, readySets: sets(t("A")) }).stop, /wait on you/);
  const prs = Array.from({ length: 6 }, () => ({ jira: "K", pr: { state: "OPEN" } }));
  assert.match(plan({ config: {}, board: prs, readySets: sets(t("A")) }).stop, /await review/);
  const four = Array.from({ length: 4 }, () => ({ jira: "K", pr: { state: "OPEN" } }));
  assert.equal(plan({ config: {}, board: four, readySets: sets(t("A"), t("B"), t("C")) }).start.length, 2); // room = maxOpenPrs - open
});
test("summary: one line per started ticket, failures shown", () => {
  const run = { at: "2026-12-12T00:00:00Z", started: [{ id: "A", slug: "A-x", ok: true }, { id: "B", slug: "B-x", ok: false, out: "boom" }] };
  const rows = [{ branch: "A-x", pr: { number: 9, isDraft: true, checks: "PASSING", review: "REVIEW_REQUIRED" } }];
  const s = summary({ rows, run });
  assert.match(s, /A: PR #9 draft/); assert.match(s, /B: FAILED to start: boom/);
});

test("plan reports the counts and limits the board shows beside a dry run", () => {
  const p = plan({ config: { cap: 2 }, board: [], readySets: sets(t("A")) });
  assert.deepEqual(p.limits, { cap: 2, maxCardsWaiting: 3, maxOpenPrs: 6 });
  assert.equal(p.waiting, 0);
  assert.equal(p.openPrs, 0);
});

test("summaryItems: one item per started ticket, bad when it failed, waits on you, or CI is red", () => {
  const run = { at: "2026-12-14T00:00:00Z", started: [{ id: "A-1", slug: "a", ok: true }, { id: "A-2", slug: "b", ok: true }, { id: "A-3", slug: "c", ok: false, out: "boom" }] };
  const rows = [{ branch: "a", pr: { number: 5, isDraft: false, checks: "PASSING", review: "" } }, { branch: "b", card: { title: "pick one" } }];
  const items = summaryItems({ rows, run });
  assert.deepEqual(items.map((i) => i.bad), [false, true, true]);
  assert.match(items[0].state, /PR #5 ready/);
  assert.match(items[1].state, /needs you: pick one/);
  assert.deepEqual(summaryItems({ rows, run: null }), []);
});

test("plan: a ticket folded into another is never started", () => {
  const p = plan({ config: {}, board: [], readySets: sets(t("A", { title: "[FOLDED -> B] Repoint specs" }), t("C")) });
  assert.deepEqual(p.start.map((x) => x.id), ["C"]);
  assert.deepEqual(p.skipped, [{ id: "A", why: "folded into another ticket" }]);
});
