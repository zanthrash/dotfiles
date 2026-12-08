import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stageInfo, spaceFor, buildRows, attentionCount, repoChips, pickRepo, filterRepo, prLabel, actionsFor, agoLabel, ageLabel } from "../logic.js";

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));
const wt = (o) => ({ repo: "r", repo_path: "/w/r", path: "/w/wt/" + (o.ticket ?? "x"), branch: "b", jira: null, ticket: "ticket-01", dirty: false, ahead: 0, unpushed: 0, age_days: 1, pr: null, stage: "building", ...o });
const pr = (o) => ({ number: 1, state: "OPEN", isDraft: false, url: "https://x/1", title: "t", review: "", checks: "NONE", ...o });

test("stageInfo: failing and changes-requested are the most urgent, unknown stages sort low", () => {
  assert.equal(stageInfo("PR: CI failing").rank, 0);
  assert.equal(stageInfo("PR: changes requested").rank, 0);
  assert.ok(stageInfo("PR: approved").rank < stageInfo("merged: safe to remove").rank);
  assert.ok(stageInfo("merged: safe to remove").rank < stageInfo("PR: in review").rank);
  assert.ok(stageInfo("building").rank < stageInfo("ready").rank);
  assert.equal(stageInfo("something new").tone, "dim");
});

test("spaceFor: pane cwd equal to or below the worktree path; not a sibling with the same prefix", () => {
  const panes = [{ space: "s1", cwd: "/w/wt/ticket-1-foo" }, { space: "s2", cwd: "/w/wt/ticket-2/sub/dir" }];
  assert.equal(spaceFor("/w/wt/ticket-1-foo", panes), "s1");
  assert.equal(spaceFor("/w/wt/ticket-2/", panes), "s2");
  assert.equal(spaceFor("/w/wt/ticket-1", panes), null);
  assert.equal(spaceFor("", panes), null);
  assert.equal(spaceFor("/w/wt/x", undefined), null);
});

test("buildRows: sorted by urgency, then repo, then ticket number (10 after 9, not after 1)", () => {
  const board = [
    wt({ ticket: "ticket-10", stage: "building", path: "/p/10" }),
    wt({ ticket: "ticket-9", stage: "building", path: "/p/9" }),
    wt({ ticket: "ticket-3", stage: "PR: in review", pr: pr({}), path: "/p/3" }),
    wt({ ticket: "ticket-5", stage: "PR: CI failing", pr: pr({ checks: "FAILING" }), path: "/p/5" }),
    wt({ ticket: "ticket-6", stage: "merged: safe to remove", pr: pr({ state: "MERGED" }), path: "/p/6" }),
  ];
  const rows = buildRows({ board });
  assert.deepEqual(rows.map((r) => r.ticket), ["ticket-5", "ticket-6", "ticket-3", "ticket-9", "ticket-10"]);
});

test("buildRows: ready sets add only ready and stackable tickets, after every worktree row", () => {
  const ready = [{ repo: "r", repo_path: "/w/r", rows: [
    { id: "ticket-01", title: "a", state: "done" }, { id: "ticket-02", title: "b", state: "in-flight" },
    { id: "ticket-03", title: "c", state: "ready" }, { id: "ticket-04", title: "d", state: "stackable", on: "ticket-02" },
    { id: "ticket-05", title: "e", state: "waiting", on: ["ticket-04"] }, { id: "ticket-06", title: "f", state: "not-ready" } ] }];
  const rows = buildRows({ board: [wt({ stage: "empty" })], ready });
  assert.deepEqual(rows.map((r) => [r.kind, r.ticket]), [["worktree", "ticket-01"], ["ready", "ticket-03"], ["ready", "ticket-04"]]);
  assert.equal(rows[2].on, "ticket-02");
});

test("buildRows: links each worktree to its open space; ticket '-' becomes null; PR title becomes the row title", () => {
  const rows = buildRows({
    board: [wt({ ticket: "-", path: "/p/a", pr: pr({ title: "Do it" }), stage: "PR: in review" }), wt({ path: "/p/b" })],
    panes: [{ space: "s9", cwd: "/p/a" }],
  });
  const a = rows.find((r) => r.path === "/p/a"), b = rows.find((r) => r.path === "/p/b");
  assert.equal(a.space, "s9"); assert.equal(a.ticket, null); assert.equal(a.title, "Do it");
  assert.equal(b.space, null);
});

test("attentionCount: failing, changes requested and merged-safe count; approved, in review and local-work do not", () => {
  const stages = ["PR: CI failing", "PR: changes requested", "merged: safe to remove", "PR: approved", "PR: in review", "merged: has local work", "building"];
  const rows = buildRows({ board: stages.map((s, i) => wt({ stage: s, path: "/p/" + i, ticket: "ticket-" + i })) });
  assert.equal(attentionCount(rows), 3);
});

test("repoChips / pickRepo / filterRepo", () => {
  const rows = buildRows({ board: [wt({ repo: "b", path: "/1" }), wt({ repo: "a", path: "/2" }), wt({ repo: "a", path: "/3" }), wt({ repo: "c", path: "/4" })] });
  assert.deepEqual(repoChips(rows), [{ name: "a", count: 2 }, { name: "b", count: 1 }, { name: "c", count: 1 }]);
  assert.equal(pickRepo(rows, "a"), "a");
  assert.equal(pickRepo(rows, "gone"), null);
  assert.equal(pickRepo(rows, null), null);
  assert.equal(filterRepo(rows, "a").length, 2);
  assert.equal(filterRepo(rows, null).length, 4);
});

test("prLabel", () => {
  assert.equal(prLabel(null), "");
  assert.equal(prLabel(pr({ number: 4, checks: "PASSING" })), "#4 · CI passing");
  assert.equal(prLabel(pr({ number: 2, isDraft: true })), "#2 · draft");
  assert.equal(prLabel(pr({ number: 7, checks: "FAILING", review: "CHANGES_REQUESTED" })), "#7 · CI failing · changes requested");
});

test("actionsFor: worktree rows", () => {
  const ids = (r) => actionsFor(r).map((a) => a.id);
  const row = (o) => buildRows({ board: [wt(o)], panes: o.space ? [{ space: o.space, cwd: o.path }] : [] })[0];
  assert.deepEqual(ids(row({ stage: "building", path: "/p/a" })), ["open-space", "submit"]);
  assert.deepEqual(ids(row({ stage: "building", path: "/p/a", space: "s1" })), ["focus-space", "submit"]);
  assert.deepEqual(ids(row({ stage: "PR: in review", pr: pr({}), path: "/p/a" })), ["open-space", "open-pr"]);
  assert.deepEqual(ids(row({ stage: "merged: safe to remove", pr: pr({ state: "MERGED" }), path: "/p/a" })), ["open-space", "open-pr", "clean"]);
  const blocked = actionsFor(row({ stage: "merged: safe to remove", pr: pr({ state: "MERGED" }), path: "/p/a", space: "s1" }));
  assert.deepEqual(blocked.map((a) => a.id), ["focus-space", "open-pr", "close-then-clean"]);
  assert.ok(blocked.at(-1).needsConfirm);
});

test("actionsFor: ready rows start tickets; Enter is the first action everywhere", () => {
  const rows = buildRows({ ready: [{ repo: "r", repo_path: "/w/r", rows: [{ id: "ticket-03", title: "c", state: "ready" }, { id: "ticket-04", title: "d", state: "stackable", on: "ticket-02" }] }] });
  assert.deepEqual(actionsFor(rows[0]).map((a) => a.id), ["start", "start-next"]);
  assert.match(actionsFor(rows[1])[0].label, /stacked on ticket-02/);
  for (const r of rows) assert.equal(actionsFor(r)[0].key, "enter");
});

test("fixtures from a real run: the merged tickets want cleanup, ready tickets come last", () => {
  const rows = buildRows({ board: fx("board"), ready: fx("ready") });
  assert.ok(rows.length > 0);
  const merged = rows.filter((r) => r.stage === "merged: safe to remove");
  assert.ok(merged.length >= 1);
  assert.equal(attentionCount(rows), merged.length);
  const firstReady = rows.findIndex((r) => r.kind === "ready");
  assert.ok(firstReady > 0);
  assert.ok(rows.slice(firstReady).every((r) => r.kind === "ready"));
  assert.ok(rows.filter((r) => r.kind === "ready").every((r) => r.stage === "ready" || r.stage === "stackable"));
});

test("agoLabel / ageLabel", () => {
  assert.equal(agoLabel(1000), "just now");
  assert.equal(agoLabel(40_000), "40s ago");
  assert.equal(agoLabel(5 * 60_000), "5m ago");
  assert.equal(agoLabel(2 * 3600_000), "2h ago");
  assert.equal(ageLabel(0), "<1d"); assert.equal(ageLabel(3), "3d"); assert.equal(ageLabel(null), "");
});
