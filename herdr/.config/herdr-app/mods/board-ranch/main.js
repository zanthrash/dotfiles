// Board: every agent as a card, in columns by state. Jump-only: a click focuses the agent's pane.
// Reads only what Herdr already shows (agents(), spaces()) plus `git rev-parse --git-common-dir` per
// space folder (read-only) to name the repo a worktree belongs to.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, run, theme, exec, closeOverlay, props, shared, setShared, checking } from "herdr";

const COLUMNS = [
  { status: "blocked", label: "Needs you" },
  { status: "working", label: "Working" },
  { status: "done", label: "Done" },
  { status: "idle", label: "Idle" },
];
// Context size in tokens and its zone ("green" | "amber" | "red") come from the sidebar's poller via shared state;
// the limits live in sheet-side-ranch/ctx.js only.
const zoneColor = (t, z) => (z === "red" ? t.blocked : z === "amber" ? t.working : t.ansi2 ?? t.done);
const resetNow = (status, z) => (status === "done" || status === "idle") && (z === "amber" || z === "red");
const fmtTokens = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
const base = p => (p ?? "").replace(/\/+$/, "").split("/").pop();

function age(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// Drops an agent's status glyph before its title.
const clean = s => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}~/]+/u, "").trim();

export default class Board extends View {
  init(_props, cx) {
    this.repos = new Map(); // live folder -> repo name
    this.busy = new Set();
    if (checking()) return;
    this.resolve(cx);
    cx.timer.every(30000, cx => cx.notify());
    cx.timer.every(4000, cx => this.resolve(cx));
  }

  // The repo behind an agent's live folder: where its git common dir lives. Falls back to the folder name.
  resolve(cx) {
    for (const p of panes()) {
      if (!p.terminal || !p.cwd) continue;
      const key = p.cwd;
      if (this.repos.has(key) || this.busy.has(key)) continue;
      this.busy.add(key);
      cx.spawn(async cx => {
        let name = base(p.cwd);
        try {
          const r = await exec("git", ["-C", p.cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], { timeout: 5000 });
          const dir = r.code === 0 ? r.stdout.trim() : "";
          if (dir) name = dir.endsWith("/.git") ? base(dir.slice(0, -5)) : base(dir);
        } catch {}
        this.repos.set(key, name);
        this.busy.delete(key);
        cx.notify();
      });
    }
  }

  card(t, a, pane, repo) {
    const pic = a.program?.icon
      ? (a.program.tint ? svg(a.program.icon).size(15).flex_none().text_color(t.foreground) : image(a.program.icon).size(15).flex_none())
      : null;
    const tokens = shared("ranch.ctx")?.[a.address] ?? 0;
    const zone = shared("ranch.zone")?.[a.address] ?? "green";
    const color = a.status === "idle" ? t.idle ?? t.dim : t[a.status] ?? t.dim;
    const detail = clean(a.pane_name ?? (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : a.title));
    const where = [repo, pane?.branch].filter(Boolean).join(" · ");
    return v_flex().id(`card-${a.address}`).flex_none().gap(3).px(10).py(8).rounded(8).bg(t.raised)
      .border_l(3).border_color(color).cursor_pointer().hover(s => s.bg(t.hover))
      .on_click(() => { closeOverlay(props().overlay); run("pane.focus", { pane: a.pane }); })
      .child(h_flex().gap(7).items_center()
        .when(Boolean(pic), el => el.child(pic))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(a.space_name || a.title))
        .when(Boolean(tokens), el => el.child(h_flex().flex_none().gap(4).items_center()
          .tooltip(`Context: ${tokens.toLocaleString()} tokens (${zone})`)
          .child(div().size(7).flex_none().rounded_full().bg(zoneColor(t, zone)))
          .child(div().text_size(11.5).text_color(zone === "green" ? t.dim : zoneColor(t, zone)).child(fmtTokens(tokens)))))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(a.since ? age(Date.now() - a.since) : "")))
      .when(Boolean(where), el => el.child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(where)))
      .when(resetNow(a.status, zone), el => el.child(div().text_size(12).text_color(zoneColor(t, zone)).child("Not busy and context is filling: a good moment to /clear or hand off")))
      .when(Boolean(detail) && detail !== a.space_name, el => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(detail)));
  }

  render() {
    const t = theme();
    const byPane = new Map(panes().map(p => [p.pane, p]));
    const repoOf = a => {
      const cwd = byPane.get(a.pane)?.cwd;
      return this.repos.get(cwd) ?? base(cwd) ?? "";
    };
    const all = agents();
    const counts = new Map();
    for (const a of all) counts.set(repoOf(a), (counts.get(repoOf(a)) ?? 0) + 1);
    const repoNames = [...counts.keys()].sort((x, y) => counts.get(y) - counts.get(x) || x.localeCompare(y));
    const picked = shared("board.repo");
    const repo = counts.has(picked) ? picked : null;
    const shown = all.filter(a => !repo || repoOf(a) === repo);
    const now = Date.now();

    const chip = (id, label, n, on, set) => h_flex().id(`chip-${id}`).h(24).px(9).gap(5).rounded(6).items_center().cursor_pointer().text_size(12)
      .when(on, el => el.bg(t.selected).text_color(t.foreground))
      .when(!on, el => el.text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => { setShared("board.repo", set); cx.notify(); })
      .child(label).child(div().text_color(t.dim).child(String(n)));

    const column = ({ status, label }) => {
      const list = shown.filter(a => a.status === status).sort((x, y) => (x.since ?? now) - (y.since ?? now));
      const color = status === "idle" ? t.muted : t[status] ?? t.dim;
      return v_flex().flex_1().h_full().min_w(0).min_h(0).gap(8)
        .child(h_flex().flex_none().h(24).px(4).gap(7).items_center().text_size(12.5).font_medium().text_color(color)
          .child(label).child(div().text_color(t.dim).child(String(list.length))))
        .child(v_flex().id(`col-${status}`).flex_1().min_h(0).gap(6).overflow_y_scrollbar()
          .children(list.map(a => this.card(t, a, byPane.get(a.pane), repoOf(a))))
          .when(list.length === 0, el => el.child(div().px(4).text_size(12).text_color(t.dim).child("None"))));
    };

    return v_flex().w_full().h(800).min_h(0).bg(t.surface).text_size(13).p(14).gap(10)
      .child(h_flex().flex_none().gap(10).items_center()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Board"))
        .child(div().text_color(t.dim).child(`${shown.length} agents · click a card to jump · Esc closes`)))
      .child(h_flex().flex_none().gap(3).flex_wrap().child(chip("all", "All repos", all.length, !repo, null))
        .children(repoNames.map(n => chip(n, n, counts.get(n), repo === n, n))))
      .child(h_flex().flex_1().min_h(0).gap(14).items_start().children(COLUMNS.map(column)));
  }
}
