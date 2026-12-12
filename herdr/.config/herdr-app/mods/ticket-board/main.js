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

const HOME = home();
const LAB = props()?.lab ?? `${HOME}/dotfiles/ticket-lab`;
const PATH = '/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$HOME/.local/share/fnm/aliases/default/bin:$PATH';
const sh = (script, ...args) => exec("sh", ["-c", `PATH="${PATH}"; ${script}`, "sh", ...args], { timeout: 120000 });
const json = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
const FONT = { head: 20, body: 16, sub: 14 };
// Docked in the 368px side panel the table does not fit: props {compact: true} draws two-line rows and a short footer.
const COMPACT = Boolean(props()?.compact);

// Panes with the space they live in, for matching worktree paths to spaces.
const panesBySpace = () => {
  const spaceOfTab = new Map(spaces().flatMap((s) => (s.tabs ?? []).map((t) => [t.id, s.id])));
  return panes().filter((p) => p.cwd && spaceOfTab.has(p.tab)).map((p) => ({ space: spaceOfTab.get(p.tab), cwd: p.cwd, status: p.status }));
};
const CACHE = `${HOME}/.cache/ticket-lab/board.json`;
const nodeCli = (args) => sh('L="$1"; shift; exec node "$L/bin/new-worktree" "$@"', LAB, ...args);

export default class TicketBoard extends View {
  init(_props, cx) {
    this.board = []; this.ready = []; this.at = 0; this.err = null; this.loading = false;
    this.sel = 0; this.repo = null; this.mode = "normal"; this.pending = ""; this.help = false;
    this.confirm = null;   // { title, lines[], yes: async () => string }
    this.note = null;      // { text, bad } one line under the list
    this.working = false;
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
        if (c && Array.isArray(c.board) && !this.board.length) { this.board = c.board; this.ready = c.ready ?? []; this.at = c.at ?? 0; cx.notify(); }
      } catch { /* no cache yet */ }
      this.refresh(cx);
    });
    cx.timer.every(60000, (cx) => this.refresh(cx));
    cx.timer.every(15000, (cx) => cx.notify());
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true; cx.notify();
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
        if (!b) throw new Error("bin/board --json gave no JSON (run ticket-lab/bin/doctor)");
        this.board = b; this.at = Date.now(); cx.notify();
        const repos = [...new Set(b.map((w) => w.repo_path))];
        const more = await Promise.all(repos.filter((r) => !known.includes(r)).map(readyFor));
        const sets = [...(await early), ...more].filter((s) => s && repos.includes(s.repo_path));
        this.ready = sets; this.err = bad[0] ?? null;
        await sh('mkdir -p "$(dirname "$1")" && printf %s "$2" > "$1"', CACHE, JSON.stringify({ board: this.board, ready: this.ready, at: this.at }));
      } catch (e) { this.err = e.message; }
      this.loading = false; cx.notify();
    });
  }

  // ---- the list as currently shown ----
  view() {
    const all = buildRows({ board: this.board, ready: this.ready, panes: panesBySpace() });
    const repo = pickRepo(all, this.repo);
    const rows = filterRepo(all, repo);
    return { all, repo, rows, items: withSections(rows), chips: repoChips(all) };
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

  // ---- keys ----
  key(e, cx) {
    const v = this.view();
    const r = keyCommand(e, { mode: this.mode, pending: this.pending, strict: Boolean(this.confirm?.strict) });
    this.pending = r.pending;
    if (this.working) return cx.notify();
    const cmd = r.cmd;
    if (!cmd) return cx.notify();
    if (this.help && cmd !== "help") { this.help = false; if (cmd === "close") return cx.notify(); }
    const row = v.rows[this.sel];
    if (["down", "up", "top", "bottom", "half-down", "half-up"].includes(cmd)) {
      this.sel = moveSel(this.sel, v.rows.length, cmd, 8);
      const at = v.items.findIndex((i) => i.type === "row" && i.index === this.sel);
      if (at >= 0) this.scroll.scroll_to_item(cmd === "top" ? 0 : at);
      this.note = null;
    } else if (cmd === "repo-prev" || cmd === "repo-next") {
      this.repo = cycleRepo(v.chips, v.repo, cmd === "repo-next" ? 1 : -1); this.sel = 0; this.scroll.scroll_to_item(0);
    } else if (cmd === "refresh") this.refresh(cx);
    else if (cmd === "help") this.help = !this.help;
    else if (cmd === "close") { if (this.confirm || this.mode !== "normal") this.cancel(); else this.leave(); }
    else if (cmd === "cancel") this.cancel();
    else if (cmd === "confirm") this.runConfirmed(cx);
    else if (cmd === "count") this.startCount(row);
    else if (cmd === "start-next") this.startNext(row, r.n, cx);
    else if (cmd === "pick") { const ans = row && answerFor(row, r.n); if (ans) this.askAccept(row, cx, ans); else this.say(`No option ${r.n} on this row`, true); }
    else if (row) this.act(row, cmd, v, cx);
    cx.notify();
  }

  cancel() { this.mode = "normal"; this.confirm = null; this.note = null; }

  // Row action by key. `enter` means the row's first action.
  act(row, cmd, v, cx) {
    const acts = actionsFor(row);
    const want = cmd === "enter" ? acts[0] : acts.find((a) => a.key === ({ "open-pr": "o", submit: "s", clean: "c", remove: "x", accept: "a" }[cmd]));
    if (!want) return this.say(`Not available for this row`, true);
    switch (want.id) {
      case "open-pr": if (/^https:\/\//.test(String(row.pr?.url))) exec("open", [row.pr.url]); break;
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
    this.task(cx, async (cx) => {
      const dry = await sh('"$1/bin/cleanup" --only "$2" --branch "$3"', LAB, row.repo, row.branch ?? "");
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
            if (!x.path || (await sh('test -e "$1"', x.path)).code !== 0) continue;
            const pl = parseCleanup((await sh('"$1/bin/cleanup" --only "$2" --branch "$3"', LAB, row.repo, row.branch ?? "")).stdout);
            const why = pl.skip.find((s) => s.branch === x.branch)?.why ?? pl.ask.find((s) => s.branch === x.branch)?.items.map((i) => i.text).join("; ");
            throw new Error(`${x.branch} was not removed: ${why ?? "unknown reason, run ticket-lab/bin/cleanup"}`);
          }
          return `Removed ${pick.total} in ${row.repo}`;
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
    if (key) { this.busy.add(key); this.note = null; } else this.say("Working…");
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
    const t0 = theme();
    // t.dim is too faint on the raised panels; lift it (and muted) until it reads at 4.5:1 on every background drawn here.
    const bgs = [t0.surface, t0.raised, t0.selected, t0.hover].filter(Boolean);
    const t = { ...t0, dim: readable(t0.dim, bgs, t0.foreground), muted: readable(t0.muted ?? t0.dim, bgs, t0.foreground) };
    const { all, repo, rows, items, chips } = this.view();
    if (this.sel >= rows.length) this.sel = Math.max(0, rows.length - 1);
    const tone = { bad: t.blocked, good: t.ansi2 ?? t.done, warn: t.working, info: t.accent, dim: t.dim };
    const bc = badgeCounts(all);
    const cur = rows[this.sel];

    const kbd = (k) => div().px(7).h(22).flex().items_center().rounded(5).bg(t.raised).border_1().border_color(t.border).text_size(FONT.sub).font_semibold().text_color(t.foreground).child(k);
    const hint = (k, label) => h_flex().gap(6).items_center().child(kbd(k)).child(div().text_size(FONT.sub).text_color(t.dim).child(label));

    const chip = (id, label, n, on, set) => h_flex().id(`chip-${id}`).h(30).px(12).gap(7).items_center().rounded(6).cursor_pointer().text_size(FONT.body)
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
      .when(!on, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { this.repo = set; this.sel = 0; cx.notify(); }).child(label).child(div().text_size(FONT.sub).text_color(t.dim).child(String(n)));

    const COL = { stage: 250, pr: 250, age: 64, space: 96 };
    const colHead = h_flex().flex_none().px(14).gap(14).items_center().h(28).text_size(FONT.sub).text_color(t.dim)
      .child(div().w(COL.stage + 18).flex_none().child("STAGE"))
      .child(div().flex_1().child("TICKET"))
      .child(div().w(COL.pr).flex_none().child("PR / CHANGES"))
      .child(div().w(COL.age).flex_none().child("AGE"))
      .child(div().w(COL.space).flex_none().child("SPACE"));

    const section = (s) => h_flex().px(14).pt(14).pb(4).gap(8).items_center().text_size(FONT.sub).font_semibold().text_color(t.dim)
      .child(s.label.toUpperCase()).child(div().font_normal().child(String(s.count)));

    const stageOf = (r) => (this.busy.has(r.key) ? "⏳ Cleaning up…" : r.stage);
    const toneOf = (r) => (this.busy.has(r.key) ? t.working : tone[r.tone] ?? t.dim);
    const stageText = (r, color) => div().flex_none().text_size(FONT.sub).text_color(color).child(stageOf(r));
    const compactLine = (r, i) => {
      const color = toneOf(r);
      const on = i === this.sel;
      const meta = [prLabel(r.pr) || changeLabel(r), ageLabel(r.ageDays)].filter(Boolean).join(" · ");
      return h_flex().id(r.key).flex_none().px(10).py(7).gap(10).items_center().rounded(8).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.sel = i; this.key({ key: "enter", modifiers: {} }, cx); })
        .child(div().w(4).h(34).flex_none().rounded_full().bg(on ? color : t.surface))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(FONT.body).font_medium().text_color(t.foreground).child([...new Set([r.jira, r.ticket ?? r.branch].filter(Boolean))].join(" ") || "(no ticket)"))
            .child(div().flex_none().text_size(FONT.sub).text_color(r.space ? tone.good : t.dim).child(r.kind === "ready" ? "" : r.space ? "● open" : "○ none")))
          .child(h_flex().gap(8).items_center()
            .child(div().size(8).flex_none().rounded_full().bg(color))
            .child(stageText(r, color))
            .child(div().flex_1().min_w(0).truncate().text_size(FONT.sub).text_color(t.dim).child(meta)))
          .when(!!subtitle(r), (el) => el.child(div().min_w(0).truncate().text_size(FONT.sub).text_color(t.dim).child(subtitle(r)))));
    };
    const wideLine = (r, i) => {
      const color = toneOf(r);
      const on = i === this.sel;
      return h_flex().id(r.key).h(64).flex_none().px(14).gap(14).items_center().rounded(8).cursor_pointer()
        .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.sel = i; this.key({ key: "enter", modifiers: {} }, cx); })
        .child(div().w(4).h(30).flex_none().rounded_full().bg(on ? color : t.surface))
        .child(h_flex().w(COL.stage).flex_none().gap(8).items_center()
          .child(div().size(10).flex_none().rounded_full().bg(color))
          .child(div().truncate().text_size(FONT.body).text_color(color).child(stageOf(r))))
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(h_flex().gap(10).items_center().min_w(0)
            .child(div().min_w(0).truncate().text_size(FONT.body).font_medium().text_color(t.foreground).child([...new Set([r.jira, r.ticket ?? r.branch].filter(Boolean))].join(" ") || "(no ticket)"))
            .child(div().flex_none().h(22).px(8).flex().items_center().rounded(11).border_1().border_color(t.border).text_size(FONT.sub).text_color(t.dim).child(r.repo)))
          .when(!!subtitle(r), (el) => el.child(div().truncate().text_size(FONT.sub).text_color(t.dim).child(subtitle(r)))))
        .child(div().w(COL.pr).flex_none().truncate().text_size(FONT.sub).text_color(t.muted ?? t.dim).child(prLabel(r.pr) || changeLabel(r)))
        .child(div().w(COL.age).flex_none().text_size(FONT.sub).text_color(t.dim).child(ageLabel(r.ageDays)))
        .child(div().w(COL.space).flex_none().text_size(FONT.sub).text_color(r.space ? tone.good : t.dim).child(r.kind === "ready" ? "" : r.space ? "● open" : "○ none"));
    };

    const line = COMPACT ? compactLine : wideLine;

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

    const helpPanel = this.help
      ? v_flex().flex_none().gap(8).p(14).rounded(8).bg(t.raised).border_1().border_color(t.border)
          .child(div().text_size(FONT.body).font_semibold().text_color(t.foreground).child("Keys"))
          .child(h_flex().gap(24).flex_wrap()
            .child(v_flex().gap(4).child(hint("j k", "down, up")).child(hint("g g", "first row")).child(hint("G", "last row")).child(hint("ctrl-d u", "half a page")))
            .child(v_flex().gap(4).child(hint("h l", "previous, next repo")).child(hint("r", "refresh")).child(hint("q", "close")).child(hint("?", "this help")))
            .child(v_flex().gap(4).child(hint("enter", "go to space, or start a ready ticket")).child(hint("o", "open the PR")).child(hint("s", "type /submit and send it")).child(hint("a", "answer the agent's card with its recommendation")).child(hint("1-9", "answer with that numbered option")).child(hint("c", "clean up merged worktrees")).child(hint("x", "remove an agent worktree")).child(hint("n", "start the next N tickets"))))
      : null;

    const acts = cur ? actionsFor(cur) : [];
    const footer = h_flex().flex_none().gap(COMPACT ? 10 : 18).items_center().flex_wrap().pt(8).border_t_1().border_color(t.border)
      .children(acts.filter((a) => a.id !== "start-next").map((a) => hint(a.key === "enter" ? "⏎" : a.key, a.label)))
      .child(div().flex_1())
      .when(!COMPACT, (el) => el.child(hint("j k", "move")).child(hint("h l", "repo")).child(hint("r", "refresh")).child(hint("?", "help")).child(hint("q", "close")))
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
      .when(!COMPACT, (el) => el.child(colHead))
      .child(list)
      .when(!!detail, (el) => el.child(detail))
      .when(!!helpPanel, (el) => el.child(helpPanel))
      .when(!!panel, (el) => el.child(panel))
      .child(footer);
  }
}
