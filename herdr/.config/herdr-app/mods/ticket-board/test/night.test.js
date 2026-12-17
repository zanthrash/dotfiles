import test from "node:test";
import assert from "node:assert/strict";
import { kickoffView, morningView } from "../night.js";

test("kickoffView: shortens titles, says where each ticket starts from, and groups skips by reason", () => {
  const v = kickoffView({
    start: [{ id: "A-1", title: "[x][y] Move thing", base: "origin/main" }, { id: "A-2", title: "A-2 Other", base: "A-1-x" }],
    skipped: [{ id: "B-1", why: "5 PRs already await review (maxOpenPrs 6)" }, { id: "B-2", why: "5 PRs already await review (maxOpenPrs 6)" }, { id: "C-1", why: "no slug" }],
    waiting: 1, openPrs: 5, limits: { cap: 3, maxCardsWaiting: 3, maxOpenPrs: 6 }, stop: null,
  });
  assert.deepEqual(v.start, [{ id: "A-1", title: "Move thing", base: "from main" }, { id: "A-2", title: "Other", base: "stacked on A-1-x" }]);
  assert.deepEqual(v.skipped, [{ why: "5 PRs already await review (maxOpenPrs 6)", ids: ["B-1", "B-2"] }, { why: "no slug", ids: ["C-1"] }]);
  assert.deepEqual(v.chips.map((c) => [c.value, Boolean(c.hot)]), [["3", false], ["1 of 3", false], ["5 of 6", false]]);
});

test("kickoffView: a stop reason is kept, and a full limit is flagged hot", () => {
  const v = kickoffView({ start: [], skipped: [], waiting: 3, openPrs: 6, limits: { cap: 3, maxCardsWaiting: 3, maxOpenPrs: 6 }, stop: "3 ticket(s) already wait on you" });
  assert.equal(v.stop, "3 ticket(s) already wait on you");
  assert.deepEqual(v.chips.map((c) => Boolean(c.hot)), [false, true, true]);
  assert.equal(kickoffView(null), null);
});

test("morningView: no run is empty; an old run is stale; items pass through", () => {
  assert.deepEqual(morningView(null, 0), { empty: true, when: null, items: [] });
  const H = 3600e3, now = Date.parse("2026-12-14T12:00:00Z");
  const v = morningView({ at: "2026-12-12T05:00:00Z", items: [{ id: "A-1", state: "x", bad: true }] }, now);
  assert.equal(v.empty, false);
  assert.equal(v.stale, true);
  assert.match(v.when, /^2d/);
  assert.equal(v.items.length, 1);
  assert.equal(morningView({ at: "2026-12-14T06:00:00Z", items: [] }, now).stale, false);
});
