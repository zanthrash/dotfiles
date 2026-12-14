import test from "node:test";
import assert from "node:assert/strict";
import { bandBar, fleetShare, span, bandRows } from "../band.js";

const H = 3600e3, NOW = 1000 * H, SPAN = 100 * H;

test("bandBar: segments become percent weights over the window, with a gap before a late start and a tail after the last", () => {
  const b = bandBar({ segments: [["agent", NOW - 50 * H, NOW - 40 * H], ["reviewers", NOW - 40 * H, NOW - 20 * H]], touches: [NOW - 45 * H] }, NOW, SPAN);
  assert.deepEqual(b.segs.map((s) => [s.who, Math.round(s.weight)]), [[null, 50], ["agent", 10], ["reviewers", 20], [null, 20]]);
  assert.equal(Math.round(b.segs.reduce((n, s) => n + s.weight, 0)), 100);
  assert.deepEqual(b.touches.map(Math.round), [55]);
});

test("bandBar: clips what started before the window, drops unknown holders and empty segments", () => {
  const b = bandBar({ segments: [["agent", NOW - 300 * H, NOW - 90 * H], ["ghost", NOW - 50 * H, NOW - 40 * H], ["you", NOW - 10 * H, NOW - 10 * H]] }, NOW, SPAN);
  assert.deepEqual(b.segs.map((s) => [s.who, Math.round(s.weight)]), [["agent", 10], [null, 90]]);
  assert.deepEqual(bandBar(undefined, NOW, SPAN).segs, [{ who: null, weight: 100 }]);
});

test("fleetShare: fractions of the total time per holder; null with no time", () => {
  const s = fleetShare([{ segments: [["agent", NOW - 10 * H, NOW - 5 * H], ["reviewers", NOW - 5 * H, NOW], ["reviewers", NOW - 20 * H, NOW - 15 * H]] }, { segments: [["you", NOW - 5 * H, NOW]] }], NOW, SPAN);
  assert.deepEqual([s.agent, s.you, s.reviewers].map((x) => Math.round(x * 100)), [25, 25, 50]);
  assert.equal(fleetShare([], NOW, SPAN), null);
});

test("span: minutes, hours, then days and hours", () => {
  assert.equal(span(20 * 60e3), "20m");
  assert.equal(span(5 * H), "5h");
  assert.equal(span(76 * H), "3d 4h");
});

test("bandRows: list order, only tickets with time, once each, capped", () => {
  const rows = [{ jira: "A-1" }, { jira: "B-2" }, { jira: "A-1" }, { ticket: "C-3" }, { jira: null, ticket: null }];
  const band = { "A-1": { segments: [] }, "C-3": { segments: [] } };
  assert.deepEqual(bandRows(rows, band).map((r) => r.key), ["A-1", "C-3"]);
  assert.equal(bandRows(rows, band, 1).length, 1);
});
