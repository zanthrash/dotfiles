// Ticket board: every ticket / worktree / Herdr space / PR in flight, most urgent first, driven by vim keys.
// Data comes from ticket-lab `bin/board --json` and `bin/ready --json` (polled and cached, never read on render).
// Nothing here pushes, merges or writes to Jira. Anything that creates or removes a worktree asks y / n first.
// Keys: j/k move, gg/G ends, ctrl-d/u half page, h/l repo, Enter go, o PR, s /submit, c clean, n start next N, r refresh, ? help, q close.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { exec, theme, home, spaces, panes, run, closeOverlay, props, checking, notify } from "herdr";
import {
  buildRows, attentionCount, repoChips, pickRepo, filterRepo, prLabel, actionsFor, agoLabel, ageLabel,
  withSections, subtitle, changeLabel, removeBlocker, localOnlyCommits, cleanupChoice, submitTarget, SUBMIT_KEYS, answerKeys, answerFor, badgeCounts, detailLines, cardView, cl, CONFIRM_STYLE, readable, keyCommand, moveSel, cycleRepo, ticketSlug, baseFor, parseCleanup,
} from "./logic.js";
import { kickoffView, morningView } from "./night.js";
import { STATES, HOLLOW, sortThreads, sendPlan, threadNeed } from "./threads.js";
import { dur, waitingHours, stuckList, whoToAsk, nudgeText, nudgeTo } from "./actions.js";
import { shortTitle, isNoise, withLifecycleRank, stageOf, needOf, holderOf, autoOf, metro, stageDetail, METRO, METRO_LABEL } from "./lifecycle.js";

const HOME = home();
const LAB = props()?.lab ?? `${HOME}/dotfiles/ticket-lab`;
const PATH = '/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.local/share/fnm/aliases/default/bin:$PATH';
const sh = (script, ...args) => exec("sh", ["-c", `PATH="${PATH}"; ${script}`, "sh", ...args], { timeout: 120000 });
const json = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
const FONT = { head: 20, body: 16, sub: 14 };
// Docked in the 368px side panel the table does not fit: props {compact: true} draws two-line rows and a short footer.
let COMPACT = Boolean(props()?.compact); // re-read in render: a docked block may not have its props at load

// Panes with the space they live in, for matching worktree paths to spaces.
const panesBySpace = () => {
  const spaceOfTab = new Map(spaces().flatMap((s) => (s.tabs ?? []).map((t) => [t.id, s.id])));
  return panes().filter((p) => p.cwd && spaceOfTab.has(p.tab)).map((p) => ({ space: spaceOfTab.get(p.tab), cwd: p.cwd, status: p.status }));
};
const CACHE = `${HOME}/.cache/ticket-lab/board.json`;
const nodeCli = (args) => sh('L="$1"; shift; exec node "$L/bin/new-worktree" "$@"', LAB, ...args);

export default class TicketBoard extends View {
  init(_props, cx) {
    this.board = []; this.ready = []; this.band = {}; this.bandNow = 0; this.radar = []; this.usualH = null; this.at = 0; this.err = null; this.loading = false;
    this.sel = 0; this.stage = null; this.showNoise = false; this.night = null; this.repo = null; this.mode = "normal"; this.pending = ""; this.help = false;
    this.confirm = null;   // { title, lines[], yes: async () => string }
    this.note = null;      // { text, bad } one line under the list
    this.working = false;
    this.checking = null;   // row key while the cleanup dry run is reading
    this.tick = 0;          // animation frame while any row is being cleaned up
    this.busy = new Set();  // row keys being acted on: the row itself says so instead of a message at the bottom
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => { await cx.sleep(60); this.handle.focus(); });
    if (checking()) return;
    // Paint the last result at once, then refresh behind it: a cold refresh takes seconds, the cache file takes milliseconds.
    cx.spawn(async (cx) => {
      try {
        const c = json(await sh('cat "$1" 2>/dev/null', CACHE));
        if (c && Array.isArray(c.board) && !this.board.length) { this.board = c.board; this.ready = c.ready ?? []; this.band = c.band ?? {}; this.bandNow = c.bandNow ?? 0; this.radar = c.radar ?? []; this.usualH = c.usualH ?? null; this.at = c.at ?? 0; cx.notify(); }
      } catch { /* no cache yet */ }
      this.refresh(cx);
    });
    this.backfill(cx);
    cx.timer.every(60000, (cx) => this.refresh(cx));
    cx.timer.every(1200000, (cx) => this.backfill(cx));
    cx.timer.every(15000, (cx) => cx.notify());
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true; this.boardLoading = true; cx.notify();
    cx.spawn(async (cx) => { while (this.boardLoading) { this.tick++; cx.notify(); await cx.sleep(450); } }); // drives the pulse on PRs whose threads are not in yet
    cx.spawn(async (cx) => {
      try {
        const bad = [];
        const readyFor = async (rp) => {
          const rows = json(await sh('"$1/bin/ready" "$2" --json', LAB, rp));
          if (rows?.error) bad.push(`${rp.split("/").pop()}: ${rows.error.replace(/^ready: /, "")}`);   // a remembered Jira epic that cannot be read
          return Array.isArray(rows) ? { repo: rp.split("/").pop(), repo_path: rp, rows } : null;
        };
        // The board (git, gh) and each repo's ready set (git, Jira) do not need each other: start the ready sets for the repos we
        // already know (cache or last refresh) now, and show the board the moment it arrives.
        const known = [...new Set(this.board.map((w) => w.repo_path))];
        const early = Promise.all(known.map(readyFor));
        const b = json(await sh('"$1/bin/board" --json', LAB));
        this.boardLoading = false;
        if (!b) throw new Error("bin/board --json gave no JSON (run ticket-lab/bin/doctor)");
        this.board = b; this.at = Date.now(); cx.notify();
        const bandP = this.loadBand();   // local file read, runs beside the ready sets
        const repos = [...new Set(b.map((w) => w.repo_path))];
        const more = await Promise.all(repos.filter((r) => !known.includes(r)).map(readyFor));
        const sets = [...(await early), ...more].filter((s) => s && repos.includes(s.repo_path));
        this.ready = sets; this.err = bad[0] ?? null; await bandP;
        await sh('mkdir -p "$(dirname "$1")" && printf %s "$2" > "$1"', CACHE, JSON.stringify({ board: this.board, ready: this.ready, band: this.band, bandNow: this.bandNow, radar: this.radar, usualH: this.usualH, at: this.at }));
      } catch (e) { this.err = e.message; }
      this.loading = false; this.boardLoading = false; cx.notify();
    });
  }

  // The event log's time per ticket (bin/timeband). A background backfill keeps the log current: at most every 20 minutes, recent PRs and transcripts only.
  async loadBand() {
    const tb = json(await sh('"$1/bin/timeband" --days 14', LAB));
    if (tb?.tickets) { this.band = tb.tickets; this.bandNow = tb.now; this.radar = tb.radar ?? []; this.usualH = tb.usual_review_h ?? null; }
  }
  backfill(cx) {
    cx.spawn(async (cx) => {
      const r = await sh('S="$HOME/.cache/ticket-lab/backfill.stamp"; if [ -z "$(find "$S" -mmin -20 2>/dev/null)" ]; then mkdir -p "$(dirname "$S")"; touch "$S"; "$1/bin/backfill" --recent 14 >/dev/null 2>&1; "$1/bin/backfill" --transcripts >/dev/null 2>&1; echo ran; fi', LAB);
      if (r.stdout.includes("ran")) { await this.loadBand(); cx.notify(); }
    });
  }

  // ---- the list as currently shown ----
  view() {
    const every = buildRows({ board: this.board, ready: this.ready, panes: panesBySpace() }).map(withLifecycleRank).sort((a, b) => a.rank - b.rank); // stable: ties keep repo / ticket order
    const hidden = this.showNoise ? 0 : every.filter(isNoise).length;
    const all = this.showNoise ? every : every.filter((r) => !isNoise(r));
    const repo = pickRepo(all, this.repo);
    const rows = filterRepo(all, repo);
    return { all, repo, rows, items: withSections(rows), chips: repoChips(all), hidden };
  }

  // Runs an async action with `working` set; however it ends, `working` is cleared and a failure is shown, so a thrown error can never leave the keys dead.
  task(cx, fn) {
    cx.spawn(async (cx) => {
      try { await fn(cx); }
      catch (e) { this.say(String(e?.message ?? e), true); }
      finally { this.working = false; cx.notify(); }
    });
  }

  say(text, bad = false) { this.note = { text, bad }; }
  leave() { if (props()?.overlay) closeOverlay(props().overlay); } // docked: nothing to close

  // A PR row's review threads (bin/board --json pr.threadList), most urgent first, or null when it has none.
  threadsOf(row) { const l = row?.pr?.threadList; return l?.length ? sortThreads(l) : null; }
  // Keys inside a PR's threads. j k pick a thread, Enter opens it, y copies a ready reply, o opens the thread on GitHub, n skips, esc climbs out.
  // ponytail: e (edit reply) and a (hand to agent) are not wired yet.
  threadKey(cmd, e, row, cx) {
    const f = this.focus, ts = (row?.key === f.key && this.threadsOf(row)) || [], ch = e.key_char ?? e.key;
    if (!ts.length) { this.focus = null; return; } // the row moved or its threads went away on refresh
    f.sel = Math.min(f.sel, ts.length - 1);
    const x = ts[f.sel];
    if (cmd === "close" || cmd === "stage-prev") { if (f.open) f.open = false; else this.focus = null; return; } // esc or h: one level back
    if (cmd === "open-pr") { if (/^https:\/\//.test(String(x.url))) exec("open", [x.url]); return; }
    if (cmd === "babysit") return this.babysit(row, cx);
    if (cmd === "down" || cmd === "up") { f.sel = moveSel(f.sel, ts.length, cmd); f.open = false; return; }
    if (cmd === "enter") { f.open = !f.open; return; }
    if (!f.open || !x) return;
    if (cmd === "copy-reply") { // y: post the drafted reply, after a strict y / n. bin/reply re-checks the live thread and refuses anything not ready.
      if (!sendPlan(x).length) return this.say(x.state === "needs-fix" ? "Locked: this reply waits for its fix" : "No reply ready for this thread", true);
      if (x.fix) return this.say("Fix + reply sending is not built yet", true);
      this.confirm = { strict: true, title: "Post this reply on GitHub?", warn: "Posts as the PR's author on " + x.path + ":" + x.line + ". Reviewers get notified.",
        lines: [x.reply.length > 300 ? x.reply.slice(0, 300) + "…" : x.reply],
        yes: async () => {
          const repoDir = row.repoPath ?? row.repo_path; // rows carry repoPath; a missing arg would shift the rest
          if (!repoDir) throw new Error("No repo folder for this row");
          const r = await sh('"$1/bin/reply" "$2" "$3" "$4" 2>&1', LAB, repoDir, String(row.pr.number), x.id);
          if (r.code !== 0) throw new Error(r.stdout.trim().split("\n").pop() || "reply failed");
          f.sel = Math.min(ts.length - 1, f.sel + 1);
          return "Posted the reply on " + x.path + ":" + x.line;
        } };
      this.mode = "confirm";
    }
    else if (cmd === "count") { f.sel = Math.min(ts.length - 1, f.sel + 1); }
  }

  // ---- keys ----
  key(e, cx) {
    const v = this.view();
    const r = keyCommand(e, { mode: this.mode, pending: this.pending, strict: Boolean(this.confirm?.strict) });
    this.pending = r.pending;
    // ponytail: Herdr closes a popup on Esc before the mod sees it, so h is the back key inside threads. Switch mod.json overlay to "window" if Esc must work.
    if (this.working) return cx.notify();
    if (this.focus && this.mode !== "confirm") { this.threadKey(r.cmd, e, v.rows[this.sel], cx); return cx.notify(); }
    if (r.cmd === "threads") { const row = v.rows[this.sel], ts = this.threadsOf(row); // t: into the PR's threads; Enter still goes to the space
      if (!ts) this.say("No review threads on this row", true); else { this.focus = { key: row.key, sel: 0, open: threadNeed(ts)?.key === "t" }; this.stage = "review"; }
      return cx.notify(); }
    const cmd = r.cmd;
    if (!cmd) return cx.notify();
    if (this.help && cmd !== "help") { this.help = false; if (cmd === "close") return cx.notify(); }
    const row = v.rows[this.sel];
    if (cmd === "stage-prev" || cmd === "stage-next") {
      if (row) { const at = METRO.indexOf(this.stage ?? stageOf(row)); this.stage = METRO[Math.max(0, Math.min(METRO.length - 1, at + (cmd === "stage-next" ? 1 : -1)))]; }
    } else if (cmd === "draft") {
      this.draft(row, cx);
    } else if (cmd === "toggle-noise") {
      this.showNoise = !this.showNoise; this.sel = 0; this.stage = null;
    } else if (cmd === "next-need") {
      const n = v.rows.length;
      for (let k = 1; k <= n; k++) { const j = (this.sel + k) % n; if (needOf(v.rows[j])) { this.sel = j; this.stage = null; const at = v.items.findIndex((i) => i.type === "row" && i.index === j); if (at >= 0) this.scroll.scroll_to_item(at); break; } }
    } else if (["down", "up", "top", "bottom", "half-down", "half-up"].includes(cmd)) {
      this.sel = moveSel(this.sel, v.rows.length, cmd, 8); this.stage = null;
      const at = v.items.findIndex((i) => i.type === "row" && i.index === this.sel);
      if (at >= 0) this.scroll.scroll_to_item(cmd === "top" ? 0 : at);
      this.note = null;
    } else if (cmd === "repo-prev" || cmd === "repo-next") {
      this.repo = cycleRepo(v.chips, v.repo, cmd === "repo-next" ? 1 : -1); this.sel = 0; this.scroll.scroll_to_item(0);
    } else if (cmd === "babysit") this.babysit(row, cx);
    else if (cmd === "refresh") this.refresh(cx);
    else if (cmd === "help") this.help = !this.help;
    else if (cmd === "close") { if (this.night) this.night = null; else if (this.confirm || this.mode !== "normal") this.cancel(); else this.leave(); }
    else if (cmd === "kickoff" || cmd === "morning") this.openNight(cmd, cx);
    else if (cmd === "cancel") this.cancel();
    else if (cmd === "confirm") this.runConfirmed(cx);
    else if (cmd === "count") this.startCount(row);
    else if (cmd === "start-next") this.startNext(row, r.n, cx);
    else if (cmd === "pick") { const ans = row && answerFor(row, r.n); if (ans) this.askAccept(row, cx, ans); else this.say(`No option ${r.n} on this row`, true); }
    else if (row) this.act(row, cmd, v, cx);
    cx.notify();
  }

  // The overnight views. Read-only: a preview of tonight's kickoff (bin/conductor kickoff --dry-run --json) and the last run's summary. Nothing is started from here.
  openNight(kind, cx) {
    if (this.night?.kind === kind) { this.night = null; return; }
    this.night = { kind, loading: true, data: null, err: null };
    cx.spawn(async (cx) => {
      try {
        const out = json(await sh(kind === "kickoff" ? '"$1/bin/conductor" kickoff --dry-run --json' : '"$1/bin/conductor" summary --json', LAB));
        if (!out) throw new Error("bin/conductor gave no JSON (run ticket-lab/bin/doctor)");
        // the babysitter's last snapshot (babysit_dry.py --save); missing file is fine
        if (this.night?.kind === kind) this.night = { kind, loading: false, data: out, err: null };
      } catch (e) { if (this.night?.kind === kind) this.night = { kind, loading: false, data: null, err: String(e?.message ?? e) }; }
      cx.notify();
    });
  }

  // Copies a polite nudge for the selected PR to the clipboard. The board never sends anything.
  draft(row, cx) {
    const h = row && waitingHours(this.band[row.jira ?? row.ticket], this.bandNow || Date.now());
    if (!row?.pr || row.pr.state !== "OPEN") return this.say("Nothing to nudge: this ticket has no open PR", true);
    if (h == null) return this.say("Nothing to nudge: this PR is not waiting on reviewers", true);
    const text = nudgeText(row, h), to = nudgeTo(row, this.radar);
    this.task(cx, async () => { await sh('printf %s "$1" | pbcopy', text); this.say("Copied for Slack" + (to ? ", send it to " + to : "") + ": " + text); });
  }

  // b: draft replies for the PR's new threads. Opens (or reuses) a "babysit" tab running Claude in the row's space, in the background,
  // and types /babysit <PR> into it once Claude is idle. The skill is read-only; drafts reach the board on its next refresh.
  babysit(row, cx) {
    const n = row?.pr?.number;
    if (!n || row.pr.state !== "OPEN") return this.say("No open PR on this row", true);
    if (!row.space || !spaces().some((s) => s.id === row.space)) return this.say("Open the space first (Enter), then press b", true);
    const keys = ["ctrl-u", ..."/babysit", "space", ...String(n), "enter"]; // live loop (user said go 2026-12-18); type "/babysit N dry" by hand for a dry pass
    this.working = true; this.say("Starting the babysitter for #" + n + "…");
    this.task(cx, async (cx) => {
      const tabOf = () => spaces().find((s) => s.id === row.space)?.tabs.find((t) => t.name === "babysit");
      if (!tabOf()) run("tab.new", { space: row.space, name: "babysit", folder: row.path, argv: ["claude"], focus: false });
      let term = null;
      for (let i = 0; i < 80 && !term; i++) { // up to 20s: Claude starting, or finishing what it was doing
        await cx.sleep(250);
        const tb = tabOf(), p = tb && panes().find((p) => p.tab === tb.id && p.terminal);
        if (p && (p.status === "idle" || p.status === "done")) term = p.terminal;
      }
      if (!term) throw new Error("The babysit tab is not ready (Claude still starting or busy). Try b again in a moment.");
      for (const k of keys) { run("terminal.send_key", { keys: k, terminal: term }); await cx.sleep(30); }
      this.say("Drafting #" + n + " in the babysit tab of its space. New drafts show up on the next refresh (r).");
    });
  }

  cancel() { this.mode = "normal"; this.confirm = null; this.note = null; }

  // Row action by key. `enter` means the row's first action.
  act(row, cmd, v, cx) {
    const acts = actionsFor(row);
    const want = cmd === "enter" ? acts[0] : acts.find((a) => a.key === ({ "open-pr": "o", submit: "s", clean: "c", remove: "x", accept: "a" }[cmd]));
    if (!want) return this.say(`Not available for this row`, true);
    switch (want.id) {
      case "open-pr":
        if (/^https:\/\//.test(String(row.pr?.url))) exec("open", [row.pr.url]);
        else this.task(cx, async () => { // no PR matched at load: ask GitHub by branch, newest first
          const u = (await sh('cd "$1" && gh pr list --state all --head "$2" --limit 1 --json url --jq ".[0].url"', row.repo_path, row.branch)).stdout.trim();
          if (/^https:\/\//.test(u)) exec("open", [u]); else this.say("GitHub has no PR for " + row.branch, true);
        });
        break;
      case "focus-space":
        if (!spaces().some((s) => s.id === row.space)) { this.say("That space is gone. Refreshing…", true); this.refresh(cx); break; }
        this.leave(); run("space.select", { id: row.space }); break;
      case "open-space": this.openSpace(row, cx); break;
      case "submit": this.submit(row, cx); break;
      case "accept": this.askAccept(row, cx, answerFor(row, "a") ?? row.card?.answer); break;
      case "clean": case "close-then-clean": this.askClean(row, cx); break;
      case "start": this.askStart(row, v, cx); break;
      case "remove-agent": this.askRemoveAgent(row, cx); break;
      default: this.say(`Not available: ${want.id}`, true);
    }
  }

  spaceName(row) { return `${row.repo} ${row.ticket ?? row.branch ?? ""}`.trim(); }

  // Opens a Claude space in `folder` through Herdr itself (no subprocess), then checks it really appeared:
  // `run` answers nothing, so a silent failure would look like "Enter does nothing".
  async openClaude(cx, { name, folder, task }) {
    const before = new Set(spaces().map((s) => s.id));
    run("space.new", { name, folder, argv: ["claude"], ...(task ? { task } : {}) });
    for (let i = 0; i < 12; i++) {
      await cx.sleep(250);
      if (spaces().some((s) => !before.has(s.id))) return true;
    }
    return false;
  }

  openSpace(row, cx) {
    this.working = true; this.say("Opening a Claude space…");
    this.task(cx, async (cx) => {
      const ok = await this.openClaude(cx, { name: this.spaceName(row), folder: row.path });
      this.working = false;
      if (ok) this.leave(); else this.say(`Herdr did not open a space in ${row.path}`, true);
      cx.notify();
    });
  }

  // s: go to the row's space, type "/submit" into its terminal and send it. The popup stays open until the keys are out
  // (closing it first cancels the task), and the keys go to that terminal by id, not to whatever has focus.
  submit(row, cx) {
    if (!row.space) return this.say("Open the space first (Enter), wait for Claude to start, then press s");
    const target = submitTarget(panes(), row.path);
    if (!target) return this.say("No terminal found in that space", true);
    this.working = true; this.say("Typing /submit…");
    run("space.select", { id: row.space });
    this.task(cx, async (cx) => {
      await cx.sleep(300); // the space has to be shown before its terminal takes keys
      for (const k of SUBMIT_KEYS) { run("terminal.send_key", { keys: k, terminal: target }); await cx.sleep(30); }
      this.leave();
    });
  }

  // a: answer the agent's card with its recommended answer. Shows the card, needs an explicit y, then types the answer
  // (letters and digits only, checked again here) plus Enter into that space's terminal and removes the card file.
  askAccept(row, cx, answer = row.card?.answer) {
    const keys = answerKeys(answer);
    const target = submitTarget(panes(), row.path);
    if (!keys || !target) return this.say("No card answer to type, or no terminal in that space", true);
    this.note = null; this.mode = "confirm";
    this.confirm = {
      strict: true,
      title: `Answer ${row.ticket ?? row.branch}?`,
      lines: (() => { const cv = cardView(row); const o = cv.options.find((x) => x.n === answer); return [cl("ask", o ? `Option ${o.n}: ${o.label}` : row.card.title), ...(o?.note ? [cl("lose", o.note)] : []), cl("info", `Types "${answer}" and Enter into the agent's prompt`)]; })(),
      yes: async (cx) => {
        run("space.select", { id: row.space });
        await cx.sleep(300);
        for (const k of keys) { run("terminal.send_key", { keys: k, terminal: target }); await cx.sleep(30); }
        await sh('rm -f "$1/.ticket/card.json" "$1/.ticket/needs-you"', row.path);
        return `Answered ${answer}`;
      },
    };
    cx.notify();
  }

  // ---- start a ready ticket (creates a local worktree and a Claude space; nothing is pushed) ----
  askStart(row, v, cx) {
    const slug = ticketSlug(row.ticket, row.file, row.slug);
    this.working = true; this.say("Reading branches…");
    this.task(cx, async (cx) => {
      const d = json(await nodeCli(["branches", row.repoPath]));
      this.working = false;
      const def = d?.branches?.find((b) => b.name === d.default)?.ref ?? null;
      const base = baseFor(row, v.all, def);
      if (!base) { this.say(row.stage === "stackable" ? `Its blocker ${row.on} has no branch here` : "Could not read the default branch", true); cx.notify(); return; }
      this.note = null; this.mode = "confirm";
      this.confirm = {
        title: `Start ${row.ticket}?`,
        lines: [`Branch ${slug}`, `From ${base}${row.stage === "stackable" ? " (stacked on its blocker)" : ""}`, "Opens Claude with /ticket in a new space. Nothing is pushed."],
        yes: async () => {
          const f = (await sh('f=$(mktemp "${TMPDIR:-/tmp}/ticket-board.XXXXXX") && printf "/ticket" > "$f" && printf "%s" "$f"')).stdout.trim();
          const r = await nodeCli(["create", row.repoPath, "--base", base, "--name", slug, "--open", "claude", "--prompt-file", f, "--space-name", `${row.repo} ${slug}`]);
          await sh('rm -f "$1"', f);
          const out = json({ stdout: r.stdout.trim().split("\n").pop() });
          if (r.code !== 0 || !out || out.error) throw new Error(out?.error ?? (r.stderr || "new-worktree failed").trim().split("\n").pop());
          return `Started ${slug}`;
        },
      };
      cx.notify();
    });
  }

  // n then 1-9: a Claude space in the repo's main checkout asked to fan out. Its skill shows a table and waits for approval.
  startCount(row) {
    if (!row) return this.say("No row selected", true);
    this.mode = "count"; this.say(`Start the next how many tickets in ${row.repo}? Press 1-9, Esc cancels`);
  }
  startNext(row, n, cx) {
    this.mode = "normal"; this.say(`Asking Claude to plan the next ${n}…`); this.working = true;
    this.task(cx, async (cx) => {
      const ok = await this.openClaude(cx, { name: `${row.repo} next ${n}`, folder: row.repoPath, task: `/ticket next ${n}` });
      this.working = false;
      if (ok) this.leave(); else this.say("Herdr did not open a space", true);
      cx.notify();
    });
  }

  // ---- clean up merged worktrees in a repo: dry run, show it, then y ----
  askClean(row, cx) {
    this.working = true; this.say(`Checking ${row.repo}…`);
    this.checking = row.key; cx.notify(); // the card itself answers the key press at once
    cx.spawn(async (cx) => { while (this.checking === row.key) { this.tick++; cx.notify(); await cx.sleep(350); } });
    this.task(cx, async (cx) => {
      let dry; try { dry = await sh('"$1/bin/cleanup" --only "$2" --branch "$3"', LAB, row.repo, row.branch ?? ""); } finally { this.checking = null; }
      const plan = parseCleanup(dry.stdout);
      const pick = cleanupChoice(plan, row);
      this.working = false;
      if (!pick.total) {
        this.say(pick.mine ? `Not removed. ${pick.mine.branch}: ${pick.mine.why}` : "Nothing to remove", true);
        cx.notify(); return;
      }
      this.note = null; this.mode = "confirm";
      const b = pick.asked;
      const closeSpace = Boolean(row.space) && (Boolean(b) || pick.remove.some((x) => x.branch === row.branch));
      const LOSE = { changes: "lose", commits: "lose", processes: "stop" };
      this.confirm = {
        strict: Boolean(b), // stopping processes or dropping unsaved work needs an explicit y
        warn: b ? `${b.branch} still has ${b.items.map((i) => ({ changes: "uncommitted changes", commits: "unpushed commits", processes: "running processes" })[i.kind] ?? i.kind).join(", ")}. y stops and discards them.` : null,
        busy: row.key,
        title: `Clean up ${row.ticket ?? row.branch} in ${row.repo}?`,
        lines: [
          ...(b ? b.items.map((i) => cl(LOSE[i.kind] ?? "ask", `${i.text}`)) : []),
          ...(closeSpace ? [cl("close", "its space and the agent running in it")] : []),
          ...(b ? [cl("remove", `worktree and local branch ${b.branch}`)] : []),
          ...pick.remove.map((x) => cl("remove", `worktree and local branch ${x.branch}  ${x.pr}`)),
          cl("keep", "the remote branch and every other worktree"),
        ],
        yes: async (cx) => {
          if (closeSpace) {
            run("space.close", { id: row.space, confirmed: true });
            for (let i = 0; i < 20 && spaces().some((s) => s.id === row.space); i++) await cx.sleep(250);
            await cx.sleep(1000); // let the agent's process exit before cleanup looks for it
          }
          const r = await sh('"$1/bin/cleanup" --only "$2" --branch "$4" --apply ${3:+--force "$3"}', LAB, row.repo, b?.branch ?? "", row.branch ?? "");
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop());
          // Still there: say why (re-run the dry run) instead of claiming it was removed.
          for (const x of pick.remove.map((y) => ({ branch: y.branch, path: y.path })).concat(b ? [{ branch: b.branch, path: row.path }] : [])) {
            if (!x.path || (await sh('test -e "$1/.git"', x.path)).code !== 0) continue; // a leftover folder without .git is no worktree: git is done, the folder is for the person
            const pl = parseCleanup((await sh('"$1/bin/cleanup" --only "$2" --branch "$3"', LAB, row.repo, row.branch ?? "")).stdout);
            const why = pl.skip.find((s) => s.branch === x.branch)?.why ?? pl.ask.find((s) => s.branch === x.branch)?.items.map((i) => i.text).join("; ");
            throw new Error(`${x.branch} was not removed: ${why ?? "unknown reason, run ticket-lab/bin/cleanup"}`);
          }
          const left = (await sh('for p in "$@"; do [ -d "$p" ] && echo "$p"; done', ...pick.remove.map((y) => y.path).concat(b ? [row.path] : []).filter(Boolean))).stdout.trim();
          return `Removed ${pick.total} in ${row.repo}` + (left ? `. Leftover files in ${left.split("\n")[0]}: delete by hand` : "");
        },
      };
      cx.notify();
    });
  }

  // ---- remove an agent worktree: the folder only, the branch and its commits stay unless you also say so ----
  askRemoveAgent(row, cx) {
    const why = removeBlocker(row);
    if (why) return this.say(why, true);
    this.working = true; this.say("Checking what is only on this machine…");
    this.task(cx, async (cx) => {
      const log = await sh('git -C "$1" log --oneline -n 6 HEAD --not --remotes', row.path);
      const local = localOnlyCommits(log.stdout);
      this.working = false; this.note = null; this.mode = "confirm";
      const name = row.branch ?? row.path;
      this.confirm = {
        title: `Remove the worktree for ${name}?`,
        lines: [
          ...(local.count ? [`${local.count}${local.count >= 6 ? "+" : ""} commit${local.count === 1 ? "" : "s"} exist only on this machine:`, ...local.lines.map((l) => `  ${l}`)] : ["No commits that exist only here."]),
          "Only the folder is removed. The branch and its commits stay.",
          row.path,
        ],
        yes: async () => {
          await sh('git -C "$1" worktree unlock "$2" 2>/dev/null; true', row.repoPath, row.path); // the harness locks the worktrees it makes
          const r = await sh('git -C "$1" worktree remove "$2"', row.repoPath, row.path);
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").pop() || "git worktree remove failed");
          if (!row.branch) return `Removed ${name}`;
          return {
            msg: `Removed the worktree. Branch ${row.branch} is kept`,
            next: {
              strict: true,
              title: `Also delete the branch ${row.branch}?`,
              lines: [local.count ? `${local.count}${local.count >= 6 ? "+" : ""} commit${local.count === 1 ? "" : "s"} exist only on this machine and would be lost.` : "Its commits are on a remote, so nothing is lost.", "n keeps the branch. Enter does not confirm; press y."],
              yes: async () => {
                const d = await sh('git -C "$1" branch -D "$2"', row.repoPath, row.branch);
                if (d.code !== 0) throw new Error((d.stderr || d.stdout).trim().split("\n").pop() || "git branch -D failed");
                return `Deleted branch ${row.branch}`;
              },
            },
          };
        },
      };
      cx.notify();
    });
  }

  runConfirmed(cx) {
    const c = this.confirm; if (!c) return;
    this.mode = "normal"; this.confirm = null; this.working = true;
    const key = c.busy;
    if (key) { this.busy.add(key); this.note = null; cx.spawn(async (cx) => { while (this.busy.has(key)) { this.tick++; cx.notify(); await cx.sleep(350); } }); } else this.say("Working…");
    this.task(cx, async (cx) => {
      try {
        const out = await c.yes(cx);
        const msg = typeof out === "string" ? out : out.msg;
        this.say(msg); notify({ title: msg, level: "success" }); this.working = false; this.refresh(cx);
        if (typeof out === "object" && out.next) { this.confirm = out.next; this.mode = "confirm"; } // e.g. then: delete the branch too?
      }
      catch (e) { this.working = false; this.say(e.message, true); }
      this.busy.delete(key);
      cx.notify();
    });
  }

  // ---- drawing ----
  render(cx) {
    COMPACT = Boolean(props()?.compact);
    const t0 = theme();
    // t.dim is too faint on the raised panels; lift it (and muted) until it reads at 4.5:1 on every background drawn here.
    const bgs = [t0.surface, t0.raised, t0.selected, t0.hover].filter(Boolean);
    const t = { ...t0, dim: readable(t0.dim, bgs, t0.foreground), muted: readable(t0.muted ?? t0.dim, bgs, t0.foreground) };
    const { all, repo, rows, items, chips, hidden } = this.view();
    if (this.sel >= rows.length) this.sel = Math.max(0, rows.length - 1);
    const tone = { bad: t.blocked, good: t.ansi2 ?? t.done, warn: t.working, info: t.accent, dim: t.dim };
    const bc = badgeCounts(all);
    const cur = rows[this.sel];

    const kbd = (k) => div().px(7).h(22).flex().items_center().rounded(5).bg(t.raised).border_1().border_color(t.border).text_size(FONT.sub).font_semibold().text_color(t.foreground).child(k);
    const pillOf = (txt, col, filled) => div().flex_none().px(9).h(22).flex().items_center().rounded(11).text_size(FONT.sub).font_semibold()
      .when(filled, (e) => e.bg(col).text_color(t.surface)).when(!filled, (e) => e.border_1().border_color(col).text_color(col)).child(txt);
    const headOf = (label, tn, n) => h_flex().gap(10).items_center().pb(6).border_b_1().border_color(t.border)
      .child(div().size(10).flex_none().rounded_full().bg(tone[tn]))
      .child(div().text_size(FONT.body + 1).font_semibold().text_color(tone[tn]).child(label))
      .when(n != null, (e) => e.child(div().px(8).h(20).flex().items_center().rounded(10).bg(t.raised).text_size(FONT.sub).font_semibold().text_color(t.foreground).child(String(n))));
    // Waiting too long on reviewers lives on the row now (was the separate "Today's actions" panel): row key -> {hours, usualH}.
    const stuckBy = new Map(stuckList(rows, this.band, this.usualH, this.bandNow || Date.now(), Infinity).map((x) => [x.row.key, x]));
    const hint = (k, label) => h_flex().gap(6).items_center().child(kbd(k)).child(div().text_size(FONT.sub).text_color(t.dim).child(label));

    const chip = (id, label, n, on, set) => h_flex().id(`chip-${id}`).h(30).px(12).gap(7).items_center().rounded(6).cursor_pointer().text_size(FONT.body)
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
      .when(!on, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { this.repo = set; this.sel = 0; cx.notify(); }).child(label).child(div().text_size(FONT.sub).text_color(t.dim).child(String(n)));

    // Section headers carry the hierarchy: loud for what needs you, calm for the rest.
    const SEC = { "Needs you": ["bad", FONT.body + 3], "Ship it, or clean up": ["good", FONT.body + 1], "In flight": ["info", FONT.body], "Ready to start": ["dim", FONT.body], "Agent worktrees": ["dim", FONT.body] };
    const section = (s) => { const [tn, size] = SEC[s.label] ?? ["dim", FONT.body], col = tone[tn] ?? t.dim;
      return h_flex().flex_none().px(12).pt(s.label === "Needs you" ? 6 : 18).pb(6).gap(10).items_center().border_b_1().border_color(t.border)
        .child(div().size(10).flex_none().rounded_full().bg(col))
        .child(div().text_size(size).font_semibold().text_color(tn === "dim" ? t.dim : col).child(s.label.toUpperCase()))
        .child(div().px(8).h(20).flex().items_center().rounded(10).bg(t.raised).text_size(FONT.sub).font_semibold().text_color(t.foreground).child(String(s.count))); };

    // The metro line, drawn: filled dot = stage done, bigger ring = where it is (its colour is the ticket's health), hollow = still ahead.
    // Each review thread is a bead on the line right after the review stop. Hollow = nothing ready yet; ringed = the one you are on.
    const beadsOf = (r, size) => { const ts = this.threadsOf(r); if (!ts) return []; const fsel = r === cur && this.focus ? this.focus.sel : -1, d = Math.max(8, Math.round(size * 0.6));
      return ts.flatMap((x, j) => { const col = tone[STATES[x.state].tone] ?? t.dim;
        return [div().w(4).h(2).flex_none().bg(t.border), div().size(j === fsel ? d + 4 : d).flex_none().rounded_full().border_1().border_color(j === fsel ? t.accent : col).when(!HOLLOW.has(x.state), (e) => e.bg(col))]; }); };
    // An open PR whose threads have not arrived yet: its review stop pulses while the board loads.
    const pulsing = (r) => this.boardLoading && r.pr?.state === "OPEN" && !Array.isArray(r.pr.threadList) && this.tick % 2 === 1;
    const metroText = (r, size) => { const ms = metro(r), lit = ms.map((s, i) => s.status !== "todo" ? i : -1).filter((i) => i >= 0), back = this.busy.has(r.key) ? this.tick % (lit.length + 1) : 0, undone = new Set(lit.slice(lit.length - back)); // cleaning up: the line unwinds from the right, again and again
      return h_flex().items_center().children(ms.map((s, i) => undone.has(i) ? { ...s, status: "todo" } : s).flatMap((s, i) => {
      const col = tone[s.tone] ?? t.dim, cur = s.status === "current", d = cur ? size + 8 : size;
      const dot = div().size(d).flex_none().flex().items_center().justify_center().rounded_full().border_1().border_color(col).when(s.status !== "todo", (el) => el.bg(col)).when(cur, (el) => el.child(div().size(d - 10).rounded_full().bg(t.surface)));
      const beads = s.id === "review" ? beadsOf(r, size) : [];
      if (s.id === "review" && pulsing(r)) return [div().size(d + 4).flex_none().rounded_full().border_1().border_color(t.accent).bg(t.accent), div().w(18).h(3).flex_none().rounded_full().bg(t.border)];
      return i < METRO.length - 1 ? [dot, ...beads, div().w(18).h(3).flex_none().rounded_full().bg(s.status === "done" ? tone.good : t.border)] : [dot, ...beads];
    })); };
    const HOLD = { you: ["you", "bad"], reviewers: ["reviewers", "info"], agent: ["agent", "dim"], none: ["", "dim"] };
    const rowLine = (r, i) => {
      const tsR = this.threadsOf(r), need = (tsR && threadNeed(tsR)) || needOf(r), on = i === this.sel, busy = this.busy.has(r.key), chk = this.checking === r.key, ask = !busy && this.mode === "confirm" && this.confirm?.busy === r.key;
      const color = busy ? t.working : tone[need ? need.tone : r.tone] ?? t.dim;
      const sk = stuckBy.get(r.key), [who, whoTone] = r.rank === 2 && !r.agent ? ["merged", "dim"] : sk && holderOf(r) === "reviewers" ? ["waiting " + dur(sk.hours), "warn"] : HOLD[holderOf(r)];
      const name = [...new Set([r.jira, r.ticket ?? r.branch].filter(Boolean))].join(" ") || r.branch || "(no ticket)";
      const base = (el) => el.id(r.key).flex_none().rounded(8).cursor_pointer().border_1().border_color(on ? t.accent : r.rank <= 1 ? t.border : t.surface)
        .when(on, (e) => e.bg(t.selected)).when(!on, (e) => e.hover((s) => s.bg(t.hover)))
        .on_click((_e, cx) => { this.sel = i; this.stage = null; this.key({ key: "enter", modifiers: {} }, cx); });
      const loud = r.rank <= 1;  // needs you, or ship it: a card with a colour bar and a filled pill
      const sweep = () => { const p = Math.abs((this.tick % 12) - 6), seg = (g) => div().flex_basis(0).flex_grow(g);  // a bright segment bouncing along the card foot, like a scanner
        return h_flex().px(14).child(h_flex().flex_1().h(3).rounded_full().bg(t.raised).child(seg(p)).child(div().flex_basis(0).flex_grow(2).rounded_full().bg(t.working)).child(seg(6 - p))); };
      return base(v_flex()).px(12).py(loud ? 11 : 8).gap(loud ? 5 : 3).when(busy || chk || ask, (e) => e.border_color(t.working))
        .child(h_flex().gap(10).items_center()
          .child(div().w(4).h(loud ? 22 : 14).flex_none().rounded_full().bg(on ? color : t.surface))
          .child(div().min_w(0).truncate().text_size(loud ? FONT.body + 3 : FONT.body).font_semibold().text_color(loud ? t.foreground : t.dim).child(name))
          .when(r.pr?.state === "OPEN", (el) => el.child(div().flex_none().px(8).h(20).flex().items_center().rounded(10).border_1().border_color(t.accent).text_size(FONT.sub).font_semibold().text_color(t.accent).child("#" + r.pr.number)))
          .child(div().flex_1())
          .when(busy || chk || ask, (el) => el.child(div().flex_none().px(8).h(20).flex().items_center().rounded(10).text_size(FONT.sub).font_semibold()
            .when(ask, (e) => e.border_1().border_color(t.working).text_color(t.working)).when(!ask, (e) => e.bg(t.working).text_color(t.surface)).child(busy ? "SWEEPING UP" : chk ? "CHECKING" : "CLEAN UP? y / n")))
          .when(!busy && !chk && !ask && !!who && whoTone !== "dim", (el) => el.child(div().flex_none().px(8).h(20).flex().items_center().rounded(10).text_size(FONT.sub).font_semibold()
            .when(whoTone === "bad", (e) => e.bg(tone.bad).text_color(t.surface)).when(whoTone !== "bad", (e) => e.border_1().border_color(t.border).text_color(tone[whoTone])).child(who)))
          .when(!busy && !chk && !ask && !!who && whoTone === "dim", (el) => el.child(div().flex_none().text_size(FONT.sub).text_color(t.dim).child(who))))
        .when(!r.agent, (el) => el.child(h_flex().px(14).py(2).child(metroText(r, loud ? 18 : 13))))
        .when(busy || chk, (el) => el.child(sweep()))
        .child(h_flex().px(14).gap(8).items_center()
          .when(!!need, (el) => el.child(div().flex_none().px(8).h(20).flex().items_center().rounded(4).bg(tone[need.tone]).text_size(FONT.sub).font_semibold().text_color(t.surface).child(need.kind)))
          .child(div().min_w(0).truncate().text_size(loud ? FONT.body : FONT.sub).text_color(loud ? t.foreground : t.dim).child(shortTitle(r) || subtitle(r) || "")));
    };

    const line = rowLine;

    const list = v_flex().id("rows").flex_1().min_h(0).gap(2).overflow_y_scrollbar().track_scroll(this.scroll)
      .children(items.map((it) => (it.type === "section" ? section(it) : line(it.row, it.index))))
      .when(rows.length === 0, (el) => el.child(div().px(14).py(20).text_size(FONT.body).text_color(t.dim).child(this.loading ? "Loading…" : "Nothing in flight.")));

    const panel = this.confirm
      ? v_flex().flex_none().gap(6).p(14).rounded(8).bg(t.raised).border_1().border_color(t.accent)
          .child(div().text_size(FONT.body).font_semibold().text_color(t.foreground).child(this.confirm.title))
          .when(!!this.confirm.warn, (el) => el.child(div().text_size(FONT.sub).font_semibold().text_color(t.working).child("⚠ " + this.confirm.warn)))
          .children(this.confirm.lines.map((l) => {
            if (typeof l === "string") return div().truncate().text_size(FONT.sub).text_color(t.dim).child(l);
            const s = CONFIRM_STYLE[l.kind] ?? CONFIRM_STYLE.info;
            const col = tone[s.tone] ?? t.dim;
            const strong = s.tone === "bad" || s.tone === "warn";
            return h_flex().gap(10).items_center()
              .child(div().w(22).flex_none().text_size(FONT.body).font_semibold().text_color(col).child(s.icon))
              .child(div().w(64).flex_none().text_size(FONT.sub).font_semibold().text_color(col).child(l.kind.toUpperCase()))
              .child(div().min_w(0).truncate().text_size(FONT.sub).when(strong, (el) => el.font_semibold()).text_color(strong ? col : t.dim).child(l.text));
          }))
          .child(h_flex().gap(16).pt(4).child(hint("y", "yes, do it")).child(hint("n", "cancel")))
      : this.note
      ? div().flex_none().px(14).py(8).text_size(FONT.body).text_color(this.note.bad ? t.blocked : t.foreground).child(this.note.text)
      : null;

    const dl = detailLines(cur);
    const cv = cur?.card ? cardView(cur) : null;
    const FACT = { bad: ["✗", t.blocked], ok: ["✓", tone.good], note: ["•", t.dim] };
    const optionRow = (o) => {
      const rec = o.recommended;
      const fg = rec ? t.surface : t.foreground, sub = rec ? t.surface : t.dim;
      return h_flex().gap(12).items_center().px(14).py(rec ? 12 : 8).rounded(10).border_1().border_color(rec ? t.accent : t.border).bg(rec ? t.accent : t.surface)
        .child(div().px(10).min_w(34).h(32).flex_none().flex().items_center().justify_center().rounded(6).bg(rec ? t.surface : t.raised).border_1().border_color(rec ? t.surface : t.border).text_size(FONT.body).font_semibold().text_color(rec ? t.accent : o.key ? t.foreground : t.muted).child(o.key ?? "or"))
        .child(v_flex().min_w(0).gap(2)
          .child(div().text_size(rec ? FONT.body + 1 : FONT.body).font_semibold().text_color(fg).child(o.label))
          .when(!!o.why, (e) => e.child(div().text_size(FONT.sub).text_color(sub).child(o.why)))
          .when(!!o.note, (e) => e.child(div().text_size(FONT.sub).font_semibold().text_color(rec ? t.surface : t.working).child("⚠ " + o.note)))
          .when(rec && !!o.key, (e) => e.child(div().text_size(FONT.sub).text_color(sub).child("asks you to confirm first"))))
        .child(div().flex_1())
        .when(rec, (e) => e.child(div().flex_none().px(10).h(22).flex().items_center().rounded(11).bg(t.surface).text_size(FONT.sub).font_semibold().text_color(t.accent).child("★ RECOMMENDED")));
    };
    const cardPanel = cv
      ? v_flex().flex_none().gap(10).p(16).rounded(10).bg(t.raised).border_1().border_color(t.blocked)
          .child(h_flex().gap(10).items_center()
            .child(div().px(12).h(26).flex().items_center().rounded(13).bg(t.blocked).text_size(FONT.sub).font_semibold().text_color(t.surface).child(cv.kind.icon + "  " + cv.kind.label))
            .child(div().flex_none().text_size(FONT.sub).font_semibold().text_color(t.foreground).child(cv.who))
            .child(div().min_w(0).truncate().text_size(FONT.sub).text_color(t.dim).child(cv.ticket)))
          .child(div().text_size(FONT.head + 2).font_semibold().text_color(t.foreground).child(cv.headline))
          .when(cv.options.length > 0, (el) => el.child(v_flex().gap(6).children(cv.options.map(optionRow))))
          .when(cv.facts.length > 0, (el) => el
            .child(div().text_size(FONT.sub).font_semibold().text_color(t.dim).child("WHAT HAPPENED"))
            .child(v_flex().gap(3)
              .children(cv.facts.map((f) => { const [icon, col] = FACT[f.kind] ?? FACT.note;
                return h_flex().gap(10).items_center()
                  .child(div().w(18).flex_none().text_size(FONT.sub).font_semibold().text_color(col).child(icon))
                  .child(div().min_w(0).text_size(FONT.sub).text_color(f.kind === "note" ? t.dim : t.foreground).child(f.text)); }))
              .when(cv.moreFacts > 0, (e) => e.child(div().text_size(FONT.sub).text_color(t.dim).child(`+${cv.moreFacts} more in the space`)))))
          .child(h_flex().gap(10).items_center().child(kbd(cv.alt.key)).child(div().text_size(FONT.sub).text_color(t.dim).child(cv.alt.title + (cv.alt.sub ? " · " + cv.alt.sub : ""))))
      : null;
    const detail = cardPanel ?? (dl.length
      ? v_flex().flex_none().gap(3).px(14).py(10).rounded(8).bg(t.raised).border_1().border_color(t.border)
          .child(div().truncate().text_size(FONT.sub).text_color(t.dim).child(dl[0]))
          .child(div().text_size(FONT.body).font_semibold().text_color(tone[cur.tone] ?? t.foreground).child(dl[1]))
          .children(dl.slice(2, -1).map((l) => div().text_size(FONT.sub).text_color(t.foreground).child(l)))
          .child(div().text_size(FONT.sub).text_color(t.dim).child(dl[dl.length - 1]))
      : null);

    // ---- the right pane: where the selected ticket is, what it needs, and what each stage holds ----
    const lab = (txt) => div().text_size(FONT.sub).font_semibold().text_color(t.dim).child(txt);
    const KIND = { ok: ["✓", tone.good], bad: ["✗", t.blocked], note: ["•", tone.warn], dim: ["·", t.dim] };
    const stageNode = (s, i, last) => {
      const col = tone[s.tone] ?? t.dim, filled = s.status !== "todo", at = (this.stage ?? stageOf(cur)) === s.id;
      return h_flex().flex_1().items_center().min_w(0)
        .child(v_flex().id("stage-" + s.id).flex_none().w(78).items_center().gap(4).cursor_pointer()
          .on_click((_e, cx) => { this.stage = s.id; cx.notify(); })
          .child(div().size(34).flex().items_center().justify_center().rounded_full().border_1().border_color(col).when(filled, (el) => el.bg(col)).text_size(FONT.body).font_semibold().text_color(filled ? t.surface : col)
            .child(s.status === "done" ? "✓" : s.status === "current" ? (s.tone === "bad" ? "!" : s.tone === "warn" ? "?" : "●") : ""))
          .child(div().text_size(FONT.sub).when(at, (el) => el.font_semibold().text_color(t.foreground)).when(!at, (el) => el.text_color(t.dim)).child(s.label))
          .child(div().h(3).w(40).rounded_full().when(at, (el) => el.bg(t.accent)))
          .when(s.id === "review" && !!this.threadsOf(cur), (el) => el.child(h_flex().gap(3).children(this.threadsOf(cur).map((x, j) => { const col = tone[STATES[x.state].tone] ?? t.dim, on = this.focus && j === this.focus.sel; return div().size(on ? 12 : 9).rounded_full().border_1().border_color(on ? t.accent : col).when(!HOLLOW.has(x.state), (e) => e.bg(col)); })))))
        .when(!last, (el) => el.child(div().flex_1().pt(15).child(div().h(4).rounded_full().bg(s.status === "done" ? tone.good : t.border))));
    };
    const needPanel = (n) => v_flex().flex_none().gap(8).p(16).rounded(10).bg(t.raised).border_1().border_color(tone[n.tone])
      .child(h_flex().child(div().px(12).h(26).flex().items_center().rounded(13).bg(tone[n.tone]).text_size(FONT.sub).font_semibold().text_color(t.surface).child(n.kind)))
      .child(div().text_size(FONT.head + 2).font_semibold().text_color(t.foreground).child(n.head))
      .child(h_flex().gap(10).items_center().child(kbd(n.key)).child(div().text_size(FONT.body).text_color(t.foreground).child(n.do)))
      .child(div().text_size(FONT.sub).text_color(t.dim).child("↳ then: " + n.then));
    const quietPanel = (txt) => v_flex().flex_none().gap(6).p(16).rounded(10).bg(t.raised).border_1().border_color(t.border)
      .child(lab("NO ACTION NEEDED")).child(div().text_size(FONT.body).text_color(t.foreground).child(txt));
    const pane = !cur ? v_flex().flex_1() : (() => {
      const sk = stuckBy.get(cur.key), w = sk ? whoToAsk(cur.pr?.requested, this.radar) : null;
      const waitPanel = !sk ? null : v_flex().flex_none().gap(8).p(16).rounded(10).bg(t.raised).border_1().border_color(tone.warn)
        .child(h_flex().gap(10).items_center().child(pillOf("WAITING TOO LONG", tone.warn, true))
          .child(div().text_size(FONT.body + 2).font_semibold().text_color(t.foreground).child(dur(sk.hours) + " with reviewers"))
          .child(div().text_size(FONT.sub).text_color(t.dim).child(sk.usualH != null ? "usual " + dur(sk.usualH) : "")))
        .child(h_flex().gap(8).items_center().child(div().w(52).flex_none().text_size(FONT.sub).text_color(t.dim).child("asked"))
          .child(div().min_w(0).truncate().text_size(FONT.body).text_color(w.asked.length ? t.foreground : t.dim).child(w.asked.length ? w.asked.join(", ") + (w.more ? "  +" + w.more : "") : "no one yet")))
        .when(w.askInstead.length > 0, (e) => e.child(h_flex().gap(8).items_center().child(div().w(52).flex_none().text_size(FONT.sub).font_semibold().text_color(tone.good).child("try"))
          .children(w.askInstead.map((x) => pillOf(x.who + "  usually " + dur(x.median_h), tone.good, false)))))
        .child(div().text_size(FONT.sub).text_color(t.dim).child("“" + nudgeText(cur, sk.hours) + "”"))
        .child(h_flex().gap(10).items_center().child(hint("d", "copy for Slack")).when(!!nudgeTo(cur, this.radar), (e) => e.child(div().text_size(FONT.sub).text_color(t.dim).child("send it to")).child(pillOf(nudgeTo(cur, this.radar), tone.good, true))));
      const ts = this.threadsOf(cur), need = (ts && threadNeed(ts)) || needOf(cur), shown = this.stage ?? stageOf(cur);
      // The review stage holds the PR's threads. Enter on the row drops in here; esc climbs back out.
      const mpill = (txt, col, filled) => div().flex_none().px(9).h(22).flex().items_center().rounded(11).text_size(FONT.sub).font_semibold()
        .when(filled, (e) => e.bg(col).text_color(t.surface)).when(!filled, (e) => e.border_1().border_color(col).text_color(col)).child(txt);
      const threadsBox = () => { const f = this.focus, sel = f ? ts[f.sel] : null;
        const box = (title, kids, col) => v_flex().flex_none().gap(4).p(12).rounded(8).bg(t.surface).border_1().border_color(col ?? t.border).child(lab(title)).children(kids);
        const threadRow = (x, j) => { const s = STATES[x.state], on = f && j === f.sel;
          return v_flex().flex_none().gap(3).px(12).py(8).rounded(8).border_1().border_color(on ? t.accent : t.border).when(on, (e) => e.bg(t.selected))
            .child(h_flex().gap(8).items_center().child(mpill(s.label, tone[s.tone], s.tone !== "dim"))
              .child(div().min_w(0).truncate().text_size(FONT.sub).text_color(t.dim).child(x.path + ":" + x.line)).child(div().flex_1())
              .child(div().flex_none().text_size(FONT.sub).text_color(t.dim).child((x.cls ?? "not drafted yet") + (x.kind === "agent" ? "  ·  agent-written" : "") + (x.outdated ? "  ·  outdated" : ""))))
            .child(div().min_w(0).truncate().text_size(FONT.body).text_color(s.tone === "dim" ? t.dim : t.foreground).child(x.comment)); };
        const open = f?.open && sel ? (() => { const s = STATES[sel.state], plan = sendPlan(sel);
          return [box("THEY SAID  ·  " + sel.by, [div().text_size(FONT.body).text_color(t.foreground).child(sel.comment)]),
            ...(sel.fix ? [box("THE FIX  ·  " + sel.fix.sha + "  ·  " + sel.fix.gates.join(", "), sel.fix.diff.map((l) => div().text_size(FONT.sub).text_color(l.startsWith("+") ? tone.good : l.startsWith("-") ? tone.bad : t.dim).child(l)), tone.good)] : []),
            ...(sel.why ? [box("WHY THE FIX FAILED", [div().text_size(FONT.body).text_color(tone.bad).child(sel.why)], tone.bad)] : []),
            box("YOUR REPLY" + (s.locked ? "  ·  LOCKED until the fix is ready" : ""), [div().text_size(FONT.body).text_color(s.locked ? t.dim : t.foreground).child(sel.reply ?? "No draft yet: the babysitter has not looked at this thread.")]),
            div().text_size(FONT.sub).text_color(t.dim).child(plan.length ? "y will " + plan.join(", then ") + " (you confirm first)." : sel.state === "needs-fix" ? "Locked: a reply never goes out before its fix." : sel.state === "new" ? "No draft yet." : "Nothing to send."),
            h_flex().gap(16).child(hint("y", plan.length ? "post reply" : "—")).child(hint("o", "open thread")).child(hint("n", "next")).child(hint("h", "back to threads"))]; })() : null;
        return v_flex().flex_none().gap(8).p(14).rounded(10).bg(t.raised).border_1().border_color(f ? t.accent : t.border)
          .child(h_flex().gap(10).items_center().child(lab("REVIEW  ·  " + ts.length + " open thread" + (ts.length === 1 ? "" : "s"))).child(div().flex_1())
            .child(f ? h_flex().gap(12).when(ts.some((x) => x.state === "new"), (e) => e.child(hint("b", "draft new"))).child(hint("j k", "thread")).child(hint("⏎", f.open ? "list" : "open")).child(hint("h", f.open ? "back" : "out")) : hint("t", "go in")))
          .children(open ?? ts.map(threadRow)); };

      const name = [...new Set([cur.jira, cur.ticket ?? cur.branch].filter(Boolean))].join(" ") || "(no ticket)";
      return v_flex().id("pane").flex_1().min_w(0).min_h(0).h_full().gap(12).overflow_y_scrollbar()
        .child(v_flex().gap(2)
          .child(h_flex().gap(10).items_center().child(div().text_size(FONT.head).font_semibold().text_color(t.foreground).child(name)).child(div().text_size(FONT.sub).text_color(t.dim).child([cur.repo, prLabel(cur.pr)].filter(Boolean).join("  ·  ")))
            .when(!!(ts && this.focus), (e) => e.child(div().text_size(FONT.sub).font_semibold().text_color(t.accent).child("›  review  ›  " + (ts?.[this.focus?.sel]?.path ?? "") + (this.focus?.open ? "  ›  open" : "")))))
          .child(div().min_w(0).truncate().text_size(FONT.body).text_color(t.dim).child(cur.title ?? subtitle(cur) ?? "")))
        .child(h_flex().flex_none().items_start().children(metro(cur).map((s, i, a) => stageNode(s, i, i === a.length - 1))))
        .child(need ? (cardPanel && cur.card ? cardPanel : needPanel(need)) : waitPanel ?? quietPanel(autoOf(cur)))
        .when(!!need && !!waitPanel, (el) => el.child(waitPanel))
        .when(shown === "review" && !!ts, (el) => el.child(threadsBox()))
        .when(!(shown === "review" && ts), (el) => el.child(v_flex().flex_none().gap(6).p(14).rounded(10).bg(t.raised)
          .child(lab(METRO_LABEL[shown].toUpperCase() + "  ·  details   (h l to walk the stages)"))
          .children(stageDetail(cur, shown).filter((x) => x.text).map((x) => { const [ic, col] = KIND[x.kind] ?? KIND.dim;
            return h_flex().gap(10).items_center().child(div().w(18).flex_none().text_size(FONT.body).font_semibold().text_color(col).child(ic)).child(div().min_w(0).text_size(FONT.body).text_color(x.kind === "dim" ? t.dim : t.foreground).child(x.text)); }))))
        .when(!!need, (el) => el.child(v_flex().flex_none().gap(4).px(4).child(lab("WITHOUT YOU")).child(div().text_size(FONT.body).text_color(t.dim).child(autoOf(cur)))));
    })();

    // ---- the overnight views, shown in place of the detail pane ----
    const nightPane = !this.night ? null : (() => {
      const n = this.night, head = (title, sub, pill) => h_flex().gap(12).items_center()
        .child(div().text_size(FONT.head).font_semibold().text_color(t.foreground).child(title))
        .when(!!pill, (e) => e.child(pillOf(pill, tone.info, false)))
        .child(div().flex_1()).child(div().text_size(FONT.sub).text_color(t.dim).child(sub));
      const card = (kids, col) => v_flex().flex_none().gap(4).px(12).py(10).rounded(8).border_1().border_color(col ?? t.border).children(kids);
      const body = [];
      if (n.loading) body.push(div().text_size(FONT.body).text_color(t.dim).child(n.kind === "kickoff" ? "Working out tonight's plan… about 15 seconds." : "Reading the last overnight run…"));
      else if (n.err) body.push(div().text_size(FONT.body).text_color(t.blocked).child(n.err));
      else if (n.kind === "kickoff") {
        const v = kickoffView(n.data);
        body.push(h_flex().gap(8).flex_wrap().children(v.chips.map((c) => pillOf(c.label + "  " + c.value, c.hot ? tone.bad : t.dim, c.hot))));
        if (v.stop) body.push(card([div().text_size(FONT.body + 2).font_semibold().text_color(tone.bad).child("STOP: " + v.stop), div().text_size(FONT.sub).text_color(t.dim).child("Nothing would start tonight until that clears.")], tone.bad));
        body.push(headOf("WOULD START", "good", v.start.length));
        body.push(...(v.start.length ? v.start.map((x) => card([
          h_flex().gap(10).items_center().child(div().flex_none().text_size(FONT.body + 2).font_semibold().text_color(t.foreground).child(x.id)).child(pillOf(x.base, t.dim, false)),
          div().min_w(0).truncate().text_size(FONT.body).text_color(t.dim).child(x.title)])) : [div().px(4).text_size(FONT.body).text_color(t.dim).child("Nothing would start.")]));
        if (v.skipped.length) {
          body.push(headOf("SKIPPED", "warn", v.skipped.reduce((a, g) => a + g.ids.length, 0)));
          body.push(...v.skipped.map((g) => v_flex().gap(1).px(4).child(div().text_size(FONT.sub).font_semibold().text_color(t.foreground).child(g.why)).child(div().text_size(FONT.sub).text_color(t.dim).child(g.ids.join(", ")))));
        }
        body.push(v_flex().flex_none().gap(4).p(12).rounded(8).bg(t.raised)
          .child(div().text_size(FONT.body).font_semibold().text_color(t.foreground).child("Nothing is started from here."))
          .child(div().text_size(FONT.sub).text_color(t.dim).child("To run it for real, in a terminal: ticket-lab/bin/conductor kickoff. It stops at the limits above, never merges and never pushes to main.")));
      } else {
        const v = morningView(n.data, Date.now()), needs = all.filter((r) => r.rank === 0).length, ship = all.filter((r) => r.rank === 1).length;
        body.push(h_flex().gap(8).children([pillOf(needs + " need you", needs ? tone.bad : t.dim, needs > 0), pillOf(ship + " ready to ship", ship ? tone.good : t.dim, ship > 0)]));
        if (v.empty) body.push(card([div().text_size(FONT.body).text_color(t.foreground).child("No overnight run logged."), div().text_size(FONT.sub).text_color(t.dim).child("K previews what tonight's kickoff would start.")]));
        else {
          if (v.stale) body.push(div().text_size(FONT.sub).text_color(tone.warn).child("This is the last logged run, " + v.when + ". Nothing has run since."));
          body.push(headOf("OVERNIGHT RUN  ·  " + v.when, v.items.some((i) => i.bad) ? "bad" : "good", v.items.length));
          body.push(...v.items.map((i) => card([h_flex().gap(10).items_center().child(div().flex_none().text_size(FONT.body + 2).font_semibold().text_color(t.foreground).child(i.id)).when(i.bad, (e) => e.child(pillOf("needs you", tone.bad, true))),
            div().text_size(FONT.body).text_color(t.dim).child(i.state)], i.bad ? tone.bad : t.border)));
        }
      }
      return v_flex().id("night").flex_1().min_w(0).min_h(0).h_full().gap(12).overflow_y_scrollbar()
        .child(head(n.kind === "kickoff" ? "Night kickoff" : "Good morning", "esc closes", n.kind === "kickoff" ? "PREVIEW ONLY" : null)).children(body);
    })();

    const helpPanel = this.help
      ? v_flex().flex_none().gap(8).p(14).rounded(8).bg(t.raised).border_1().border_color(t.border)
          .child(div().text_size(FONT.body).font_semibold().text_color(t.foreground).child("Keys"))
          .child(h_flex().gap(24).flex_wrap()
            .child(v_flex().gap(4).child(hint("j k", "down, up")).child(hint("g g", "first row")).child(hint("G", "last row")).child(hint("ctrl-d u", "half a page")))
            .child(v_flex().gap(4).child(hint("h l", "walk the stages")).child(hint("tab", "next ticket that needs you")).child(hint("H L", "previous, next repo")).child(hint("r", "refresh")).child(hint("q", "close")).child(hint("?", "this help")))
            .child(v_flex().gap(4).child(hint("enter", "go to space, or start a ready ticket")).child(hint("o", "open the PR")).child(hint("t", "review threads (h back out)")).child(hint("b", "draft replies for new threads")).child(hint("s", "type /submit and send it")).child(hint("a", "answer the agent's card with its recommendation")).child(hint("1-9", "answer with that numbered option")).child(hint("c", "clean up merged worktrees")).child(hint("x", "remove an agent worktree")).child(hint("n", "start the next N tickets"))))
      : null;

    const acts = cur ? actionsFor(cur) : [];
    const footer = h_flex().flex_none().gap(COMPACT ? 10 : 18).items_center().flex_wrap().pt(8).border_t_1().border_color(t.border)
      .children(acts.filter((a) => a.id !== "start-next").map((a) => hint(a.key === "enter" ? "⏎" : a.key, a.label)))
      .child(div().flex_1())
      .when(!COMPACT, (el) => el.child(hint("j k", "ticket")).when(!!this.threadsOf(cur), (el) => el.child(hint("t", "threads"))).child(hint("h l", "stage")).child(hint("tab", "next need")).child(hint("d", "nudge")).child(hint("K", "kickoff")).child(hint("m", "morning")).child(hint("?", "more")).child(hint("q", "close")))
      .when(COMPACT, (el) => el.child(hint("?", "help")));

    return v_flex().id("ticket-board").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_click(() => this.handle.focus()) // a click anywhere gives the docked panel the keyboard
      .size_full().min_h(0).bg(t.surface).p(COMPACT ? 12 : 20).gap(12)
      .child(h_flex().flex_none().gap(COMPACT ? 4 : 12).when(COMPACT, (el) => el.flex_wrap()).items_center()
        .child(div().text_size(FONT.head).font_semibold().text_color(t.foreground).child("Tickets"))
        .when(bc.needs > 0, (el) => el.child(div().px(10).h(26).flex().items_center().rounded(13).bg(t.blocked).text_size(FONT.sub).font_semibold().text_color(t.surface).child(`${bc.needs} need${bc.needs === 1 ? "s" : ""} you`)))
        .when(bc.cleanup > 0, (el) => el.child(div().px(10).h(26).flex().items_center().rounded(13).border_1().border_color(t.border).text_size(FONT.sub).text_color(t.dim).child(`${bc.cleanup} to clean up`)))
        .child(div().flex_1())
        .child(div().flex_none().text_size(FONT.sub).text_color(t.dim).child(this.loading ? "refreshing…" : this.at ? `updated ${agoLabel(Date.now() - this.at)}` : "loading…")))
      .child(h_flex().flex_none().gap(4).flex_wrap().child(chip("all", "All repos", all.length, !repo, null))
        .children(chips.map((c) => chip(c.name, c.name, c.count, repo === c.name, c.name))))
      .when(!!this.err, (el) => el.child(div().text_size(FONT.body).text_color(t.blocked).child(this.err)))
      .child(COMPACT ? list : h_flex().flex_1().min_h(0).gap(16).items_stretch()
        .child(v_flex().w(420).flex_none().min_h(0).h_full().child(list))
        .child(nightPane ?? pane))
      .when(!!helpPanel, (el) => el.child(helpPanel))
      .when(!!panel, (el) => el.child(panel))
      .when(hidden > 0, (el) => el.child(div().flex_none().text_size(FONT.sub).text_color(t.dim).child(`${hidden} branch${hidden === 1 ? "" : "es"} with no ticket hidden. A shows them.`)))
      .child(footer);
  }
}
