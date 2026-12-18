import test from "node:test";
import assert from "node:assert/strict";
import { dur, waitingHours, stuckList, whoToAsk, nudgeText, nudgeTo, fastest } from "../actions.js";

const H = 3600e3, NOW = 1000 * H;
const pr = (o = {}) => ({ number: 7, state: "OPEN", isDraft: false, title: "move x", requested: ["arashidian_rba", "frontend-team"], ...o });
const row = (key, o = {}) => ({ jira: key, pr: pr(), ...o });
const band = (h, who = "reviewers", end = NOW) => ({ segments: [["agent", end - h * H - 5 * H, end - h * H], [who, end - h * H, end]] });

test("dur: minutes, hours, then days and hours", () => {
  assert.equal(dur(0.2), "12m"); assert.equal(dur(5), "5h"); assert.equal(dur(76), "3d 4h"); assert.equal(dur(null), "");
});

test("waitingHours: only when the last segment is the reviewers' and runs to now", () => {
  assert.equal(waitingHours(band(10), NOW), 10);
  assert.equal(waitingHours(band(10, "you"), NOW), null);
  assert.equal(waitingHours(band(10, "reviewers", NOW - 3 * H), NOW), null); // merged or stale: the clock stopped
  assert.equal(waitingHours(undefined, NOW), null);
});

test("stuckList: past max(24h, 2x usual), longest first, open non-draft PRs only", () => {
  const rows = [row("A-1"), row("A-2"), row("A-3"), row("A-4", { pr: pr({ isDraft: true }) }), row("A-5", { pr: pr({ state: "MERGED" }) })];
  const b = { "A-1": band(30), "A-2": band(100), "A-3": band(10), "A-4": band(200), "A-5": band(200) };
  assert.deepEqual(stuckList(rows, b, 12, NOW).map((x) => x.key), ["A-2", "A-1"]);
  assert.deepEqual(stuckList(rows, b, 20, NOW).map((x) => x.key), ["A-2"]);   // usual 20h: the bar is 40h
  assert.deepEqual(stuckList(rows, b, 12, NOW, 1).map((x) => x.key), ["A-2"]);
});

test("whoToAsk: shows who is already asked, and the fastest people who are not", () => {
  const radar = [{ who: "fast_rba", median_h: 0.7 }, { who: "arashidian_rba", median_h: 2 }, { who: "ok_rba", median_h: 5 }];
  const w = whoToAsk(["arashidian_rba", "a", "b", "c", "d"], [...radar, { who: "slow_rba", median_h: 38 }]);
  assert.deepEqual(w.asked, ["arashidian", "a", "b"]); assert.equal(w.more, 2);
  assert.deepEqual(w.askInstead.map((x) => x.who), ["fast"]);   // ok (5h) and slow (38h) are not suggested
});

test("nudgeText: no name in the body, always a link; nudgeTo picks the fastest person asked, else first asked, else fastest", () => {
  const p = { pr: pr({ requested: ["slow_rba", "quick_rba", "frontend-team"], url: "https://github.com/o/r/pull/7" }) };
  const radar = [{ who: "quick_rba" }, { who: "slow_rba" }];
  const text = nudgeText(p, 76);
  assert.match(text, /^Hi! .*waiting about 3d 4h for review: https:\/\/github\.com\/o\/r\/pull\/7 /);
  assert.doesNotMatch(text, /quick|slow/);
  assert.match(nudgeText({ pr: pr({ title: "", url: undefined }) }, 5), /PR #7/);
  assert.equal(nudgeTo(p, radar), "quick");
  assert.equal(nudgeTo(p, []), "slow");
  assert.equal(nudgeTo({ pr: pr({ requested: ["frontend-team"] }) }, [{ who: "fast_rba" }]), "fast");
  assert.equal(nudgeTo({ pr: pr({ requested: [] }) }, []), null);
});

test("fastest: needs 2+ reviews and trims the login suffix", () => {
  assert.deepEqual(fastest([{ who: "a_rba", reviews: 1, median_h: 0.1 }, { who: "b_rba", reviews: 3, median_h: 0.7 }]), [{ who: "b", median_h: 0.7, reviews: 3 }]);
});
