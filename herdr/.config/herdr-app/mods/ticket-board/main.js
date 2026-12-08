// Ticket board: every ticket / worktree / Herdr space / PR in flight, most urgent first.
// Data comes from ticket-lab `bin/board --json` and `bin/ready --json` (polled, cached; never on render).
// This slice is read-and-jump: Enter/click goes to a row's space (or opens one), `o` opens its PR, `r` refreshes.
// Starting, submitting and cleaning up are not wired yet.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, theme, home, spaces, panes, run, closeOverlay, props, checking, notify } from "herdr";
import { buildRows, attentionCount, repoChips, pickRepo, filterRepo, prLabel, actionsFor, agoLabel, ageLabel } from "./logic.js";

const HOME = home();
const LAB = props()?.lab ?? `${HOME}/dotfiles/ticket-lab`;
const PATH = '/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH';
const sh = (script, ...args) => exec("sh", ["-c", `PATH="${PATH}"; ${script}`, "sh", ...args], { timeout: 90000 });
const json = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };

// Panes with the space they live in, for matching worktree paths to spaces.
const panesBySpace = () => {
  const spaceOfTab = new Map(spaces().flatMap((s) => (s.tabs ?? []).map((t) => [t.id, s.id])));
  return panes().filter((p) => p.cwd && spaceOfTab.has(p.tab)).map((p) => ({ space: spaceOfTab.get(p.tab), cwd: p.cwd }));
};

export default class TicketBoard extends View {
  init(_props, cx) {
    this.board = []; this.ready = []; this.at = 0; this.err = null; this.loading = false;
    this.sel = 0; this.repo = null;
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(60000, (cx) => this.refresh(cx));
    cx.timer.every(15000, (cx) => cx.notify());
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true; cx.notify();
    cx.spawn(async (cx) => {
      try {
        const b = json(await sh('"$1/bin/board" --json', LAB));
        if (!b) throw new Error("bin/board --json gave no JSON (run ticket-lab/bin/doctor)");
        const repos = [...new Set(b.map((w) => w.repo_path))];
        const sets = await Promise.all(repos.map(async (rp) => {
          const rows = json(await sh('"$1/bin/ready" "$2" --json', LAB, rp));
          return Array.isArray(rows) ? { repo: rp.split("/").pop(), repo_path: rp, rows } : null;
        }));
        this.board = b; this.ready = sets.filter(Boolean); this.at = Date.now(); this.err = null;
      } catch (e) { this.err = e.message; }
      this.loading = false; cx.notify();
    });
  }

  act(row, id, cx) {
    if (id === "open-pr" && /^https:\/\//.test(String(row.pr?.url))) exec("open", [row.pr.url]);
    else if (id === "focus-space") { closeOverlay(props()?.overlay); run("space.select", { id: row.space }); }
    else if (id === "open-space") {
      exec("herdr-app", ["do", "space.new", JSON.stringify({ name: `${row.repo} ${row.ticket ?? row.branch ?? ""}`.trim(), folder: row.path, argv: ["claude"] })], { timeout: 15000 })
        .then((r) => { if (r.code === 0) closeOverlay(props()?.overlay); else notify({ title: "Could not open a space", body: row.path, level: "error" }); });
    } else notify({ title: "Not wired yet", body: id, level: "info" });
  }

  render(cx) {
    const t = theme();
    const all = buildRows({ board: this.board, ready: this.ready, panes: panesBySpace() });
    const repo = pickRepo(all, this.repo);
    const rows = filterRepo(all, repo);
    if (this.sel >= rows.length) this.sel = Math.max(0, rows.length - 1);
    const tone = { bad: t.blocked, good: t.done, warn: t.working, info: t.accent, dim: t.dim };
    const attn = attentionCount(all);

    const chip = (id, label, n, on, set) => h_flex().id(`chip-${id}`).h(24).px(9).gap(5).rounded(6).items_center().cursor_pointer().text_size(12)
      .when(on, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!on, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { this.repo = set; cx.notify(); }).child(label).child(div().text_color(t.dim).child(String(n)));

    const line = (r, i) => {
      const a = actionsFor(r)[0];
      const color = tone[r.tone] ?? t.dim;
      return h_flex().id(r.key).px(10).py(6).gap(10).items_center().rounded(6).cursor_pointer()
        .when(i === this.sel, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { this.sel = i; this.act(r, a.id, cx); })
        .child(div().size(8).flex_none().rounded_full().bg(color))
        .child(div().w(150).flex_none().truncate().text_size(12).text_color(color).child(r.stage))
        .child(v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(13).text_color(t.foreground).child([r.jira, r.ticket ?? r.branch].filter(Boolean).join(" ") || "(no ticket)"))
          .child(div().truncate().text_size(11.5).text_color(t.dim).child([r.repo, r.title].filter(Boolean).join(" · "))))
        .child(div().w(210).flex_none().truncate().text_size(12).text_color(t.dim).child(prLabel(r.pr)))
        .child(div().w(40).flex_none().text_size(12).text_color(t.dim).child(ageLabel(r.ageDays)))
        .child(div().w(70).flex_none().text_size(12).text_color(r.space ? t.done : t.dim).child(r.kind === "ready" ? "" : r.space ? "● space" : "○ none"));
    };

    return v_flex().w_full().h(760).min_h(0).bg(t.surface).text_size(13).p(14).gap(10)
      .child(h_flex().flex_none().gap(10).items_center()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Tickets"))
        .when(attn > 0, (el) => el.child(div().px(8).h(20).flex().items_center().rounded(10).bg(t.blocked).text_size(11.5).text_color(t.surface).child(`${attn} need attention`)))
        .child(div().flex_1())
        .child(div().text_color(t.dim).child(this.loading ? "refreshing…" : this.at ? `updated ${agoLabel(Date.now() - this.at)}` : "loading…"))
        .child(div().id("refresh").px(8).py(2).rounded(5).cursor_pointer().text_color(t.dim).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.refresh(cx)).child("Refresh")))
      .child(h_flex().flex_none().gap(3).flex_wrap().child(chip("all", "All repos", all.length, !repo, null))
        .children(repoChips(all).map((c) => chip(c.name, c.name, c.count, repo === c.name, c.name))))
      .when(!!this.err, (el) => el.child(div().text_color(t.blocked).child(this.err)))
      .child(v_flex().id("rows").flex_1().min_h(0).gap(2).overflow_y_scrollbar()
        .children(rows.map(line))
        .when(rows.length === 0 && !this.loading, (el) => el.child(div().px(4).text_color(t.dim).child("Nothing in flight."))));
  }
}
