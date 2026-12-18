import test from "node:test";
import assert from "node:assert/strict";
import { shortTitle, isNoise, rankOf, withLifecycleRank, stageOf, needOf, holderOf, healthOf, autoOf, metro, stageDetail, METRO } from "../lifecycle.js";

const row = (o = {}) => ({ stage: "building", pr: null, card: null, agentState: null, dirty: false, ahead: 0, space: "s1", ...o });
const pr = (o = {}) => ({ number: 7, state: "OPEN", isDraft: false, review: "REVIEW_REQUIRED", checks: "PASSING", ...o });

test("stageOf: before a PR it follows the agent's state, then the work on disk", () => {
  assert.equal(stageOf(row({ agentState: "planning" })), "plan");
  assert.equal(stageOf(row({ agentState: "building" })), "build");
  assert.equal(stageOf(row({ agentState: "verifying" })), "prove");
  assert.equal(stageOf(row({ agentState: "proved" })), "prove");
  assert.equal(stageOf(row({ ahead: 2 })), "build");
  assert.equal(stageOf(row()), "plan");
});

test("stageOf: an open PR is review; approved + green + mergeable is ready; merged and done are merged", () => {
  assert.equal(stageOf(row({ pr: pr() })), "review");
  assert.equal(stageOf(row({ pr: pr({ isDraft: true, review: "APPROVED" }) })), "review");
  assert.equal(stageOf(row({ pr: pr({ review: "APPROVED" }) })), "ready");
  assert.equal(stageOf(row({ pr: pr({ review: "APPROVED", mergeable: "CONFLICTING" }) })), "review");
  assert.equal(stageOf(row({ pr: pr({ state: "MERGED" }) })), "merged");
  assert.equal(stageOf(row({ stage: "done in Jira" })), "merged");
});

test("needOf: a card is a need, with its colour; a clash is red, a decision amber", () => {
  assert.equal(needOf(row({ card: { type: "decision", title: "date-fns or dayjs?", answer: "1" } })).tone, "warn");
  assert.equal(needOf(row({ card: { type: "conflict", title: "x" } })).tone, "bad");
  assert.equal(needOf(row({ card: { type: "decision", title: "q", answer: "1" } })).key, "a");
  assert.equal(needOf(row({ card: { type: "decision", title: "q" } })).key, "⏎");
});

test("needOf: PR problems the human must know about, most urgent first; a quiet PR needs nothing", () => {
  assert.equal(needOf(row({ pr: pr({ mergeable: "CONFLICTING", checks: "FAILING" }) })).kind, "MERGE CLASH");
  assert.equal(needOf(row({ pr: pr({ checks: "FAILING" }) })).kind, "CI FAILING");
  assert.equal(needOf(row({ pr: pr({ review: "CHANGES_REQUESTED" }) })).kind, "COMMENTS");
  const n = needOf(row({ pr: pr({ threads: { human: 2, bot: 1 } }) }));
  assert.equal(n.kind, "COMMENTS");
  assert.match(n.head, /2 human comments/);
  assert.equal(needOf(row({ pr: pr() })), null);
  assert.equal(needOf(row({ pr: pr({ review: "APPROVED" }) })).kind, "SHIP IT");
});

test("a finished ticket is never a need, even with a stale card", () => {
  assert.equal(needOf(row({ stage: "done", card: { type: "waiting", title: "x" } })), null);
  assert.equal(needOf(row({ pr: pr({ state: "MERGED" }), card: { type: "note", title: "x" } })), null);
});

test("holderOf: you when a need exists, reviewers while a quiet PR waits, agent before a PR, none when merged", () => {
  assert.equal(holderOf(row({ card: { type: "decision", title: "q" } })), "you");
  assert.equal(holderOf(row({ pr: pr() })), "reviewers");
  assert.equal(holderOf(row({ agentState: "building" })), "agent");
  assert.equal(holderOf(row({ pr: pr({ state: "MERGED" }) })), "none");
});

test("healthOf and metro: done dots are green, the current dot wears the health colour, the rest are dim", () => {
  const m = metro(row({ pr: pr({ checks: "FAILING" }) }));
  assert.deepEqual(m.map((s) => s.status), ["done", "done", "done", "current", "todo", "todo"]);
  assert.deepEqual(m.map((s) => s.tone), ["good", "good", "good", "bad", "dim", "dim"]);
  assert.equal(healthOf(row({ agentState: "building" })), "info");
  assert.equal(metro(row({ pr: pr({ state: "MERGED" }) })).every((s) => s.status === "done"), true);
  assert.equal(metro(row()).length, METRO.length);
});

test("metro: a ticket that is only ready to start has an empty line", () => {
  assert.equal(metro({ kind: "ready" }).every((s) => s.status === "todo" && s.tone === "dim"), true);
});

test("rankOf: a clash or open comments is needs-you even if the old stage said approved; ship it next; merged is cleanup", () => {
  assert.equal(rankOf(row({ rank: 1, pr: pr({ review: "APPROVED", mergeable: "CONFLICTING" }) })), 0);
  assert.equal(rankOf(row({ rank: 3, pr: pr({ threads: { human: 1, bot: 0 } }) })), 0);
  assert.equal(rankOf(row({ rank: 1, pr: pr({ review: "APPROVED" }) })), 1);
  assert.equal(rankOf(row({ rank: 2, stage: "done" })), 2);
  assert.equal(rankOf(row({ rank: 1, pr: pr({ review: "APPROVED", checks: "PENDING" }) })), 3); // approved but CI running: nothing to do yet
  assert.equal(rankOf({ ...row(), agent: true, rank: 8 }), 8);
  assert.equal(withLifecycleRank(row({ rank: 3, attention: false, pr: pr({ checks: "FAILING" }) })).attention, true);
});

test("isNoise: untracked branches and agent worktrees hide; anything with a ticket, a PR, a card or ticket tooling stays", () => {
  const w = (o) => row({ kind: "worktree", jira: null, managed: false, agent: false, ...o });
  assert.equal(isNoise(w({})), true);
  assert.equal(isNoise(w({ agent: true, managed: true })), true);
  assert.equal(isNoise(w({ jira: "A-1" })), false);
  assert.equal(isNoise(w({ pr: pr() })), false);
  assert.equal(isNoise(w({ managed: true })), false);
  assert.equal(isNoise(w({ card: { type: "note", title: "x" } })), false);
  assert.equal(isNoise({ kind: "ready" }), false);
});

test("shortTitle drops the commit prefix, the leading key and layering tags", () => {
  assert.equal(shortTitle({ jira: "EMFTD-118", title: "chore(EMFTD-118): scaffold app-frame" }), "scaffold app-frame");
  assert.equal(shortTitle({ jira: "EMFTD-130", title: "EMFTD-130 Move FormTextField to seller domain" }), "Move FormTextField to seller domain");
  assert.equal(shortTitle({ jira: "EMFTD-123", title: "[layering][move] Move dayjs-locale" }), "Move dayjs-locale");
  assert.equal(shortTitle({ title: "plain" }), "plain");
  assert.equal(shortTitle({ title: null }), "");
});

test("holderOf: a ready-to-start ticket has no holder yet", () => {
  assert.equal(holderOf({ kind: "ready" }), "none");
});

test("autoOf says what happens without you", () => {
  assert.match(autoOf(row({ pr: pr() })), /reviewers/);
  assert.match(autoOf(row({ pr: pr({ checks: "PENDING" }) })), /CI/);
  assert.match(autoOf(row({ agentState: "planning" })), /approval/);
  assert.match(autoOf(row({ stage: "done" })), /Finished/);
});

test("stageDetail: later stages are not reached; review lists CI, review state, threads, conflicts", () => {
  assert.match(stageDetail(row({ agentState: "building" }), "review")[0].text, /Not reached/);
  const d = stageDetail(row({ pr: pr({ checks: "FAILING", review: "CHANGES_REQUESTED", threads: { human: 1, bot: 2 }, mergeable: "MERGEABLE" }) }), "review");
  assert.deepEqual(d.map((x) => x.kind), ["dim", "bad", "bad", "bad", "note", "ok"]);
  assert.equal(stageDetail(row({ pr: pr() }), "review")[0].text, "PR #7");
});
