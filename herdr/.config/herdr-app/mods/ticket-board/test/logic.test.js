import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cardView, answerFor, cl, CONFIRM_STYLE, nextAction, badgeCounts, detailLines, agentStatusFor, answerKeys, stageInfo, spaceFor, buildRows, attentionCount, repoChips, pickRepo, filterRepo, prLabel, actionsFor, agoLabel, ageLabel, sectionOf, withSections, keyCommand, moveSel, cycleRepo, ticketSlug, baseFor, parseCleanup, contrast, readable, subtitle, changeLabel, isAgentPath, AGENT_RANK, removeBlocker, localOnlyCommits, cleanupChoice, submitTarget, SUBMIT_KEYS } from "../logic.js";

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
  assert.ok(rows.slice(firstReady).every((r) => r.kind === "ready" || r.agent)); // only agent worktrees may follow the ready rows
  assert.ok(rows.filter((r) => r.kind === "ready").every((r) => r.stage === "ready" || r.stage === "stackable"));
});

test("agoLabel / ageLabel", () => {
  assert.equal(agoLabel(1000), "just now");
  assert.equal(agoLabel(40_000), "40s ago");
  assert.equal(agoLabel(5 * 60_000), "5m ago");
  assert.equal(agoLabel(2 * 3600_000), "2h ago");
  assert.equal(ageLabel(0), "<1d"); assert.equal(ageLabel(3), "3d"); assert.equal(ageLabel(null), "");
});

test("withSections: four chunks in urgency order, each with a count; row index points back into the rows", () => {
  const stages = ["PR: CI failing", "merged: safe to remove", "PR: in review", "building"];
  const ready = [{ repo: "r", repo_path: "/w/r", rows: [{ id: "ticket-20", title: "x", state: "ready" }] }];
  const rows = buildRows({ board: stages.map((s, i) => wt({ stage: s, path: "/p/" + i, ticket: "ticket-" + i })), ready });
  const items = withSections(rows);
  assert.deepEqual(items.filter((i) => i.type === "section").map((i) => [i.label, i.count]),
    [["Needs you", 1], ["Ship it, or clean up", 1], ["In flight", 2], ["Ready to start", 1]]);
  assert.deepEqual(items.filter((i) => i.type === "row").map((i) => i.index), [0, 1, 2, 3, 4]);
  assert.equal(items[0].type, "section");
  assert.equal(sectionOf(7), "Ready to start");
  assert.deepEqual(withSections([]), []);
});

const key = (k, mods = {}) => ({ key: k, key_char: k.length === 1 ? k : undefined, modifiers: mods });
test("keyCommand: vim movement, gg needs two presses, G goes to the end", () => {
  assert.equal(keyCommand(key("j")).cmd, "down");
  assert.equal(keyCommand(key("down")).cmd, "down");
  assert.equal(keyCommand(key("k")).cmd, "up");
  const first = keyCommand(key("g"));
  assert.equal(first.cmd, null); assert.equal(first.pending, "g");
  assert.equal(keyCommand(key("g"), { pending: "g" }).cmd, "top");
  assert.equal(keyCommand(key("j"), { pending: "g" }).cmd, "down");
  assert.equal(keyCommand(key("G")).cmd, "bottom");
  assert.equal(keyCommand(key("d", { control: true })).cmd, "half-down");
  assert.equal(keyCommand(key("u", { control: true })).cmd, "half-up");
  assert.equal(keyCommand(key("h")).cmd, "stage-prev");
  assert.equal(keyCommand(key("l")).cmd, "stage-next");
  assert.equal(keyCommand(key("H")).cmd, "repo-prev");
  assert.equal(keyCommand(key("L")).cmd, "repo-next");
  assert.equal(keyCommand(key("tab")).cmd, "next-need");
  assert.equal(keyCommand(key("A")).cmd, "toggle-noise");
  assert.equal(keyCommand(key("d")).cmd, "draft");
  assert.equal(keyCommand(key("y")).cmd, "copy-reply");
  assert.equal(keyCommand(key("K")).cmd, "kickoff");
  assert.equal(keyCommand(key("m")).cmd, "morning");
});

test("keyCommand: action keys, close keys, and chords with cmd/alt are ignored", () => {
  for (const [k, cmd] of [["enter", "enter"], ["o", "open-pr"], ["s", "submit"], ["c", "clean"], ["n", "count"], ["r", "refresh"], ["?", "help"], ["q", "close"], ["escape", "close"], ["x", "remove"]])
    assert.equal(keyCommand(key(k)).cmd, cmd, k);
  assert.equal(keyCommand(key("j", { alt: true })).cmd, null);
  assert.equal(keyCommand(key("j", { platform: true })).cmd, null);
  assert.equal(keyCommand(key("z")).cmd, null);
});

test("keyCommand: count mode takes 1-9 only; confirm mode takes y / n; Esc backs out of both", () => {
  assert.deepEqual(keyCommand(key("3"), { mode: "count" }), { cmd: "start-next", n: 3, pending: "" });
  assert.equal(keyCommand(key("0"), { mode: "count" }).cmd, null);
  assert.equal(keyCommand(key("j"), { mode: "count" }).cmd, null);
  assert.equal(keyCommand(key("escape"), { mode: "count" }).cmd, "cancel");
  assert.equal(keyCommand(key("y"), { mode: "confirm" }).cmd, "confirm");
  assert.equal(keyCommand(key("enter"), { mode: "confirm" }).cmd, "confirm");
  assert.equal(keyCommand(key("n"), { mode: "confirm" }).cmd, "cancel");
  assert.equal(keyCommand(key("escape"), { mode: "confirm" }).cmd, "cancel");
  assert.equal(keyCommand(key("j"), { mode: "confirm" }).cmd, null);
});

test("moveSel clamps at both ends; empty list stays 0", () => {
  assert.equal(moveSel(0, 5, "up"), 0);
  assert.equal(moveSel(4, 5, "down"), 4);
  assert.equal(moveSel(2, 5, "top"), 0);
  assert.equal(moveSel(2, 5, "bottom"), 4);
  assert.equal(moveSel(1, 20, "half-down", 6), 7);
  assert.equal(moveSel(3, 20, "half-up", 6), 0);
  assert.equal(moveSel(3, 0, "down"), 0);
});

test("cycleRepo: all, then repos by chip order; stops at both ends", () => {
  const chips = [{ name: "a", count: 2 }, { name: "b", count: 1 }];
  assert.equal(cycleRepo(chips, null, 1), "a");
  assert.equal(cycleRepo(chips, "a", 1), "b");
  assert.equal(cycleRepo(chips, "b", 1), "b");
  assert.equal(cycleRepo(chips, "a", -1), null);
  assert.equal(cycleRepo(chips, null, -1), null);
  assert.equal(cycleRepo(chips, "gone", 1), "a");
});

test("Jira ready rows: slug and key come from ready", () => {
  const set = { repo: "r", repo_path: "/w/r", rows: [{ id: "EMFTD-123", title: "t", file: "", state: "ready", on: null, slug: "EMFTD-123-move-x" }] };
  const [row] = buildRows({ board: [], ready: [set] });
  assert.equal(row.jira, "EMFTD-123");
  assert.equal(ticketSlug(row.ticket, row.file, row.slug), "EMFTD-123-move-x");
  assert.equal(ticketSlug("ticket-10", "10-x.md", null), "ticket-10-x");   // scratch rows unchanged
});

test("ticketSlug and baseFor", () => {
  assert.equal(ticketSlug("ticket-10", "10-stock-vocabulary-tell.md"), "ticket-10-stock-vocabulary-tell");
  assert.equal(ticketSlug("ticket-10", null), "ticket-10");
  const board = [wt({ ticket: "ticket-11", branch: "ticket-11-eager", path: "/p/11" })];
  const ready = [{ repo: "r", repo_path: "/w/r", rows: [{ id: "ticket-13", title: "x", state: "stackable", on: "ticket-11" }, { id: "ticket-14", title: "y", state: "ready" }, { id: "ticket-15", title: "z", state: "stackable", on: "ticket-99" }] }];
  const rows = buildRows({ board, ready });
  const by = (id) => rows.find((r) => r.ticket === id);
  assert.equal(baseFor(by("ticket-14"), rows, "main"), "main");
  assert.equal(baseFor(by("ticket-13"), rows, "main"), "ticket-11-eager");
  assert.equal(baseFor(by("ticket-15"), rows, "main"), null);
});

test("fixtures: every ready row has a slug", () => {
  const rows = buildRows({ board: [], ready: fx("ready") }).filter((r) => r.kind === "ready");
  assert.ok(rows.length > 0);
  for (const r of rows) assert.match(ticketSlug(r.ticket, r.file), /^ticket-\d+-.+/);
});

test("parseCleanup: remove and skip lines from a dry run", () => {
  const text = `DRY RUN (nothing will change): 2 of 3 merged worktrees are safe to remove
  remove  meat-proxy-cli     ticket-09-scaffold-module-and-interfaces #1  /Users/zan/work/.worktrees/a
  skip    software-factory   claude/pin-be1685f                       a running process is using it

Re-run with --apply to remove the lines marked 'remove'.`;
  const p = parseCleanup(text);
  assert.deepEqual(p.remove, [{ repo: "meat-proxy-cli", branch: "ticket-09-scaffold-module-and-interfaces", pr: "#1", path: "/Users/zan/work/.worktrees/a" }]);
  assert.deepEqual(p.skip, [{ repo: "software-factory", branch: "claude/pin-be1685f", why: "a running process is using it" }]);
  assert.deepEqual(parseCleanup(""), { remove: [], ask: [], skip: [] });
});

test("contrast: black on white is 21, same colour is 1, non-hex is null", () => {
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
  assert.equal(contrast("#336699", "#336699"), 1);
  assert.equal(contrast("red", "#fff"), null);
});

test("readable: lifts a dim colour until it reads on every background, leaves a good one alone", () => {
  const bgs = ["#11161d", "#262b33", "#323843"];
  const dim = "#6b7078";
  assert.ok(Math.min(...bgs.map((b) => contrast(dim, b))) < 4.5);
  const fixed = readable(dim, bgs, "#e6e9ee");
  for (const b of bgs) assert.ok(contrast(fixed, b) >= 4.5, `${fixed} on ${b}`);
  assert.equal(readable("#e6e9ee", bgs, "#ffffff"), "#e6e9ee");
  assert.equal(readable("rgba(1,2,3,.5)", bgs, "#fff"), "rgba(1,2,3,.5)");
  assert.equal(readable(dim, [], "#fff"), dim);
});

test("subtitle is the PR title or the last commit subject; changeLabel is what the branch holds, only without a PR", () => {
  const row = (o) => buildRows({ board: [wt({ path: "/p/x", ...o })] })[0];
  assert.equal(subtitle(row({ pr: pr({ title: "Do it" }), stage: "PR: in review" })), "Do it");
  assert.equal(subtitle(row({ ahead: 1, subject: "Research: graphics capability detection" })), "Research: graphics capability detection");
  assert.equal(subtitle(row({ subject: null })), "");
  const ready = buildRows({ ready: [{ repo: "r", repo_path: "/w/r", rows: [{ id: "ticket-03", title: "c", state: "ready" }] }] })[0];
  assert.equal(subtitle(ready), "c");
  assert.equal(changeLabel(ready), "");
  assert.equal(changeLabel(row({ ahead: 1 })), "1 commit ahead");
  assert.equal(changeLabel(row({ ahead: 3, dirty: true })), "3 commits ahead · uncommitted");
  assert.equal(changeLabel(row({ ahead: 0, dirty: true })), "uncommitted");
  assert.equal(changeLabel(row({ ahead: 0 })), "");
  assert.equal(changeLabel(row({ ahead: 2, pr: pr({}), stage: "PR: in review" })), "");
});

test("agent worktrees without a PR get their own last section and stay out of the badge", () => {
  assert.ok(isAgentPath("/w/r/.claude/worktrees/agent-abc"));
  assert.ok(isAgentPath("/Users/z/.local/share/factory/worktrees/repo-1/github-5-1"));
  assert.ok(isAgentPath("/Users/z/.claude/plugins/data/factory/worktrees/repo/x"));
  assert.ok(!isAgentPath("/w/.worktrees/r.ticket-11-x"));
  assert.ok(!isAgentPath(null));
  const board = [
    wt({ ticket: "ticket-1", path: "/w/.worktrees/t1", stage: "building" }),
    wt({ ticket: "-", path: "/w/r/.claude/worktrees/agent-a", stage: "building", branch: "research/x" }),
    wt({ ticket: "-", path: "/w/r/.claude/worktrees/agent-b", stage: "stale", branch: "research/y" }),
    wt({ ticket: "ticket-2", path: "/w/r/.claude/worktrees/agent-c", stage: "merged: safe to remove", pr: pr({ state: "MERGED" }) }),
  ];
  const ready = [{ repo: "r", repo_path: "/w/r", rows: [{ id: "ticket-9", title: "n", state: "ready" }] }];
  const rows = buildRows({ board, ready });
  assert.deepEqual(rows.filter((r) => r.agent).map((r) => r.branch), ["research/x", "research/y"]);
  assert.ok(rows.filter((r) => r.agent).every((r) => r.rank === AGENT_RANK && !r.attention));
  // a merged agent worktree has a PR: it keeps its normal place and still counts for cleanup
  const merged = rows.find((r) => r.ticket === "ticket-2");
  assert.ok(!merged.agent); assert.ok(merged.attention);
  assert.deepEqual(rows.map((r) => r.kind === "ready" ? "ready" : r.agent ? "agent" : "ticket").filter((v, i, a) => a.indexOf(v) === i), ["ticket", "ready", "agent"]);
  const secs = withSections(rows).filter((i) => i.type === "section");
  assert.equal(secs.at(-1).label, "Agent worktrees"); assert.equal(secs.at(-1).count, 2);
  assert.equal(attentionCount(rows), 1);
});

test("actionsFor: agent worktrees offer x (remove, keeps branch) after the default action; ticket rows do not", () => {
  const rows = buildRows({ board: [wt({ ticket: "-", path: "/w/r/.claude/worktrees/agent-a", branch: "research/x", ahead: 1 }), wt({ ticket: "ticket-1", path: "/w/.worktrees/t1" })] });
  const agent = rows.find((r) => r.agent), ticket = rows.find((r) => !r.agent);
  assert.deepEqual(actionsFor(agent).map((a) => a.id), ["open-space", "remove-agent"]);
  assert.ok(actionsFor(agent).at(-1).needsConfirm);
  assert.ok(!actionsFor(ticket).some((a) => a.id === "remove-agent"));
});

test("removeBlocker: never forces; an open space or uncommitted changes block it", () => {
  const row = (o, panes = []) => buildRows({ board: [wt({ ticket: "-", path: "/w/r/.claude/worktrees/agent-a", ...o })], panes })[0];
  assert.equal(removeBlocker(row({})), null);
  assert.match(removeBlocker(row({ dirty: true })), /uncommitted/);
  assert.match(removeBlocker(row({}, [{ space: "s1", cwd: "/w/r/.claude/worktrees/agent-a" }])), /space/);
  assert.match(removeBlocker(buildRows({ board: [wt({ path: "/w/.worktrees/t1" })] })[0]), /Not an agent/);
});

test("localOnlyCommits: counts the commits that exist on no remote", () => {
  assert.deepEqual(localOnlyCommits("abc123 Add a thing\ndef456 Fix it\n"), { count: 2, lines: ["abc123 Add a thing", "def456 Fix it"] });
  assert.deepEqual(localOnlyCommits(""), { count: 0, lines: [] });
});

test("keyCommand: a strict confirm (destructive) needs an explicit y; Enter does nothing", () => {
  assert.equal(keyCommand(key("enter"), { mode: "confirm", strict: true }).cmd, null);
  assert.equal(keyCommand(key("y"), { mode: "confirm", strict: true }).cmd, "confirm");
  assert.equal(keyCommand(key("n"), { mode: "confirm", strict: true }).cmd, "cancel");
});

test("keyCommand: real Herdr key events carry control characters in key_char for named keys; the name wins", () => {
  const named = (key, ch) => ({ key, key_char: ch, modifiers: { shift: false, control: false, alt: false, platform: false, function: false } });
  assert.equal(keyCommand(named("enter", "\n")).cmd, "enter");
  assert.equal(keyCommand(named("escape", "\u001b")).cmd, "close");
  assert.equal(keyCommand(named("down", undefined)).cmd, "down");
  assert.equal(keyCommand(named("enter", "\n"), { mode: "confirm" }).cmd, "confirm");
  assert.equal(keyCommand(named("enter", "\n"), { mode: "confirm", strict: true }).cmd, null);
  assert.equal(keyCommand(named("escape", "\u001b"), { mode: "count" }).cmd, "cancel");
  // printable keys still read from key_char: shift gives G, and a plain digit works in count mode
  assert.equal(keyCommand(named("g", "G")).cmd, "bottom");
  assert.deepEqual(keyCommand(named("3", "3"), { mode: "count" }), { cmd: "start-next", n: 3, pending: "" });
  // ctrl-d arrives as key "d" with the control modifier
  assert.equal(keyCommand({ key: "d", key_char: undefined, modifiers: { control: true } }).cmd, "half-down");
});

test("cleanupChoice: the row's live processes and unsaved work are offered with details; other rows' are not", () => {
  const plan = parseCleanup(`  remove  r   ticket-09-a  #1  /p/9
  ask     r   ticket-12-b  changes: uncommitted, lost if removed: M a.js | processes: claude pid 1, nx pid 2
  ask     r   ticket-15-e  processes: zsh pid 3
  skip    r   ticket-13-c  could not check for running processes`);
  assert.deepEqual(plan.ask[0].items, [{ kind: "changes", text: "uncommitted, lost if removed: M a.js" }, { kind: "processes", text: "claude pid 1, nx pid 2" }]);
  const row = (branch) => ({ ...buildRows({ board: [wt({ branch, path: "/p/12" })], panes: [] })[0] });
  const mine = cleanupChoice(plan, row("ticket-12-b"));
  assert.equal(mine.asked.branch, "ticket-12-b");
  assert.equal(mine.total, 2);
  assert.equal(mine.mine, null);
  assert.deepEqual(mine.others.map((x) => x.branch), ["ticket-15-e", "ticket-13-c"]);
  // a hard skip is never offered
  const hard = cleanupChoice(plan, row("ticket-13-c"));
  assert.equal(hard.asked, null); assert.equal(hard.mine.why, "could not check for running processes"); assert.equal(hard.total, 1);
  // not in the plan at all
  assert.equal(cleanupChoice(plan, row("ticket-99")).mine, null);
  assert.equal(cleanupChoice({ remove: [], ask: [], skip: [] }, row("x")).total, 0);
});

test("submitTarget: the worktree's terminal, preferring the agent; never a sibling folder or a mod pane", () => {
  const panes = [
    { pane: "p1", terminal: "t1", cwd: "/w/wt/ticket-1-foo", status: null },
    { pane: "p2", terminal: "t2", cwd: "/w/wt/ticket-1-foo/sub", status: "idle" },
    { pane: "p3", terminal: "t3", cwd: "/w/wt/ticket-1", status: "idle" },
    { pane: "p4", terminal: null, cwd: "/w/wt/ticket-1-foo", mod: "files" },
  ];
  assert.equal(submitTarget(panes, "/w/wt/ticket-1-foo"), "t2");
  assert.equal(submitTarget(panes.slice(0, 1), "/w/wt/ticket-1-foo/"), "t1");
  assert.equal(submitTarget(panes, "/w/wt/ticket-1-fo"), null);
  assert.equal(submitTarget(panes, ""), null);
  assert.equal(submitTarget(undefined, "/x"), null);
  assert.deepEqual(SUBMIT_KEYS.join(""), "/submitenter");
});

test("needs-you reason shows in the stage and sorts first", () => {
  const rows = buildRows({ board: [{ path: "/w/a", repo: "r", repo_path: "/r", branch: "b", stage: "needs you", needs_you: "plan approval" }] });
  assert.equal(rows[0].stage, "needs you");
  assert.equal(rows[0].reason, "plan approval");
  assert.equal(rows[0].rank, 0);
});

test("card: accept action only with an answer and a space; answerKeys refuses anything but letters and digits", () => {
  const base = { kind: "worktree", agent: false, pr: null, stage: "needs you: decision: pick", space: "s1", card: { answer: "yes" } };
  assert.ok(actionsFor(base).some((a) => a.id === "accept" && a.key === "a" && a.needsConfirm));
  assert.ok(!actionsFor({ ...base, space: null }).some((a) => a.id === "accept"));
  assert.ok(!actionsFor({ ...base, card: { answer: null } }).some((a) => a.id === "accept"));
  assert.deepEqual(answerKeys("y2"), ["ctrl-u", "y", "2", "enter"]); // clears the prompt first
  assert.equal(answerKeys("rm -rf /"), null);
  assert.equal(answerKeys(null), null);
  assert.equal(keyCommand({ key: "a", key_char: "a" }).cmd, "accept");
});

test("card view: recommended option first, every option says its key, a card with no numbers still gets one highlighted option", () => {
  const card = { type: "decision", title: "Pick", context: ["lint FAILS: boundary", "types, tests pass", "FYI", "a", "b"], recommend: "2: add a scoped rule (needs steward sign-off); unblocks now", alternative: "1: promote X first. 3: copy Y", answer: "2" };
  const row = { card, space: "s1", jira: "E-1", title: "T" };
  const v = cardView(row);
  assert.deepEqual(v.options.map((o) => [o.n, o.key, o.recommended]), [["2", "a", true], ["1", "1", false], ["3", "3", false]]);
  assert.equal(v.options[0].label, "add a scoped rule"); assert.equal(v.options[0].note, "needs steward sign-off"); assert.equal(v.options[0].why, "unblocks now");
  assert.deepEqual(v.facts.map((f) => f.kind), ["bad", "ok", "note", "note"]); assert.equal(v.moreFacts, 1);
  assert.equal(answerFor(row, "a"), "2"); assert.equal(answerFor(row, "3"), "3"); assert.equal(answerFor(row, "7"), null);
  assert.equal(keyCommand({ key: "3", key_char: "3" }).cmd, "pick");
  const plain = cardView({ card: { type: "approval", title: "Push?", recommend: "type /submit", alternative: "change it first", answer: "yes" }, space: "s1" });
  assert.deepEqual(plain.options.map((o) => [o.n, o.key, o.recommended]), [["yes", "a", true], [null, null, false]]);
  assert.equal(cardView({ card: { title: "x", recommend: "y" }, space: null }).options[0].key, null); // no space: nothing to type into
});

test("a stopped agent with no card still shows as needing you; a working one does not", () => {
  const w = { path: "/w/a", repo: "r", repo_path: "/r", branch: "b", stage: "building", pr: null, card: null, managed: true };
  const row = (status) => buildRows({ board: [w], panes: [{ space: "s1", cwd: "/w/a", status }] })[0];
  assert.equal(row("idle").stage, "waiting");
  assert.match(row("idle").reason, /^agent stopped/);
  const ctx = row("idle").card.context.join("|"); // says what the board knows, so the human is not left guessing
  assert.match(ctx, /wrote no card/); assert.match(ctx, /no PR yet/); assert.match(ctx, /worktree clean/);
  assert.equal(buildRows({ board: [{ ...w, managed: false }], panes: [{ space: "s1", cwd: "/w/a", status: "idle" }] })[0].stage, "building"); // not a lab worktree
  assert.equal(row("idle").rank, 0);
  assert.match(row("blocked").reason, /blocked/);
  assert.equal(row("working").stage, "building");
  // after a PR opens, an idle agent is just babysitting; blocked still needs you
  const pr = { state: "OPEN", isDraft: true, checks: "PENDING", review: "" };
  assert.equal(buildRows({ board: [{ ...w, pr, stage: "draft PR" }], panes: [{ space: "s1", cwd: "/w/a", status: "idle" }] })[0].stage, "draft PR");
});

test("row title comes from the epic data, subtitle leads with the reason, badge splits needs-you from clean-up, detail lists context", () => {
  const w = { path: "/w/a", repo: "r", repo_path: "/r", branch: "b", jira: "EMFTD-9", ticket: "EMFTD-9", stage: "building", pr: null, subject: "", managed: true,
    card: { type: "decision", title: "pick one", context: ["why", "evidence"], recommend: "1", alternative: "2", answer: "1" } };
  const rows = buildRows({ board: [w, { path: "/w/b", repo: "r", repo_path: "/r", branch: "c", stage: "merged: safe to remove", pr: { state: "MERGED" } }], ready: [{ repo: "r", repo_path: "/r", rows: [{ id: "EMFTD-9", title: "Move X", state: "in-flight" }] }], panes: [{ space: "s1", cwd: "/w/a", status: "working" }] });
  const r = rows.find((x) => x.jira === "EMFTD-9");
  assert.equal(r.title, "Move X");
  assert.equal(subtitle(r), "pick one  ·  Move X");
  assert.deepEqual(badgeCounts(rows), { needs: 1, cleanup: 1 });
  const d = detailLines(r);
  assert.equal(d[0], "EMFTD-9  Move X");
  assert.ok(d.includes("evidence") && d.includes("Recommend: 1"));
  assert.match(d.at(-1), /^a  answers "1"/);
  assert.match(d.at(-2), /^→ Press a to answer "1"/);
  assert.deepEqual(detailLines({ card: null }), []);
});

test("a finished ticket (Jira done, no PR) is not waiting; next action says what to do, from the situation", () => {
  const w = { path: "/w/a", repo: "r", repo_path: "/r", branch: "b", jira: "EMFTD-9", ticket: "EMFTD-9", stage: "building", pr: null, managed: true, agent_state: "planning" };
  const panes = [{ space: "s1", cwd: "/w/a", status: "idle" }];
  const ready = (state) => [{ repo: "r", repo_path: "/r", rows: [{ id: "EMFTD-9", title: "T", state }] }];
  const live = buildRows({ board: [w], ready: ready("in-flight"), panes })[0];
  assert.equal(live.stage, "waiting");
  assert.match(nextAction(live), /plan is ready/i);
  assert.match(subtitle(live), /^Its plan is ready/);
  const done = buildRows({ board: [w], ready: ready("done"), panes })[0];
  assert.equal(done.stage, "done in Jira");
  assert.equal(done.card, null);
  assert.ok(actionsFor(done).some((a) => a.id === "remove-agent"));
  assert.match(nextAction(done), /Nothing to do/);
  assert.equal(buildRows({ board: [{ ...w, agent_state: "done" }], ready: ready("in-flight"), panes })[0].stage, "done");
  assert.match(nextAction(buildRows({ board: [{ ...w, agent_state: "proved" }], panes })[0]), /Press s/);
  assert.match(nextAction({ card: { type: "unproven" } }), /ticket-lab\/bin\/prove/);
});

test("confirm lines carry a kind with an icon; destructive kinds are red or amber, untouched is green", () => {
  assert.deepEqual(cl("lose", "3 commits"), { kind: "lose", text: "3 commits" });
  for (const k of ["lose", "remove"]) assert.equal(CONFIRM_STYLE[k].tone, "bad");
  for (const k of ["stop", "close"]) assert.equal(CONFIRM_STYLE[k].tone, "warn");
  assert.equal(CONFIRM_STYLE.keep.tone, "good");
  assert.ok(Object.values(CONFIRM_STYLE).every((s) => s.icon));
});
