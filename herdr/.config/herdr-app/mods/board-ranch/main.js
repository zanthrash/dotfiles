// Board: every agent as a card, in columns by state. Jump-only: a click focuses the agent's pane.
// Reads only what Herdr already shows (agents(), spaces()) plus `git rev-parse --git-common-dir` per
// space folder (read-only) to name the repo a worktree belongs to.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, panes, terminals, run, theme, exec, closeOverlay, props, shared, setShared, checking } from "herdr";

const COLUMNS = [
  { status: "blocked", label: "Needs you" },
  { status: "working", label: "Working" },
  { status: "done", label: "Done" },
  { status: "idle", label: "Idle" },
];
// Context size in tokens and its zone ("green" | "amber" | "red") come from the sidebar's poller via shared state;
// the limits live in sheet-side-ranch/ctx.js only.
const zoneColor = (t, z) => (z === "red" ? t.blocked : z === "amber" ? t.working : t.ansi2 ?? t.done);
const fmtTokens = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`);
// Association comes from the labels hcx stamps on every worker/reviewer (herdr.role/task/mode/round/coordinator).
const ROLE_GLYPH = { worker: "W", reviewer: "R" };
const taskColor = (t, slug) => { let h = 0; for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0; return [t.ansi4, t.ansi5, t.ansi6, t.ansi3, t.ansi2].filter(Boolean)[h % 5] ?? t.foreground; };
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

  card(t, a, pane, repo, assoc) {
    const pic = a.program?.icon
      ? (a.program.tint ? svg(a.program.icon).size(15).flex_none().text_color(t.foreground) : image(a.program.icon).size(15).flex_none())
      : null;
    const tokens = shared("ranch.ctx")?.[a.address] ?? 0;
    const zone = shared("ranch.zone")?.[a.address] ?? "green";
    const color = a.status === "idle" ? t.idle ?? t.dim : t[a.status] ?? t.dim;
    const detail = clean(a.pane_name ?? (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : a.title));
    const where = [repo, pane?.branch].filter(Boolean).join(" · ");
    const L = assoc.labels, task = L["herdr.task"], role = L["herdr.role"];
    const partner = assoc.partner, kids = assoc.kids;
    const linked = Boolean(assoc.key) && this.hoverKey === assoc.key;
    const tcol = task ? taskColor(t, task) : t.dim;
    const dotOf = x => div().size(7).flex_none().rounded_full().bg(x.status === "idle" ? t.idle ?? t.dim : t[x.status] ?? t.dim);
    return v_flex().id(`card-${a.address}`).flex_none().gap(3).px(10).py(8).rounded(8).bg(t.raised)
      .border_l(3).border_color(color).cursor_pointer().hover(s => s.bg(t.hover))
      .when(linked, el => el.border_1().border_color(tcol))
      .on_hover((h, cx) => { const k = h ? assoc.key : null; if (this.hoverKey !== k && (h || this.hoverKey === assoc.key)) { this.hoverKey = k; cx.notify(); } })
      .on_click(() => { closeOverlay(props().overlay); run("pane.focus", { pane: a.pane }); })
      .child(h_flex().gap(7).items_center()
        .when(Boolean(pic), el => el.child(pic))
        .when(ROLE_GLYPH[role], el => el.child(h_flex().flex_none().w(18).h(18).items_center().justify_center().rounded(4).bg(tcol).text_size(11).font_semibold().text_color(t.surface).child(ROLE_GLYPH[role])))
        .child(div().flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).child(assoc.name || a.space_name || a.title))
        .when(Boolean(tokens), el => el.child(h_flex().flex_none().gap(4).items_center()
          .tooltip(`Context: ${tokens.toLocaleString()} tokens (${zone})`)
          .child(div().size(7).flex_none().rounded_full().bg(zoneColor(t, zone)))
          .child(div().text_size(11.5).text_color(zone === "green" ? t.dim : zoneColor(t, zone)).child(fmtTokens(tokens)))))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(a.since ? age(Date.now() - a.since) : "")))
      .when(Boolean(task), el => el.child(h_flex().gap(6).items_center()
        .child(h_flex().flex_none().h(18).px(7).items_center().justify_center().rounded(9).border_1().border_color(tcol).text_size(11).text_color(tcol).child(task))
        .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child([L["herdr.mode"], L["herdr.round"] && `r${L["herdr.round"]}`].filter(Boolean).join(" · ")))))
      .when(Boolean(where), el => el.child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(where)))
      .when(Boolean(partner), el => el.child(h_flex().id(`partner-${a.address}`).gap(5).items_center().text_size(12).text_color(t.dim).cursor_pointer()
        .hover(s => s.text_color(t.foreground))
        .on_click(() => { closeOverlay(props().overlay); run("pane.focus", { pane: partner.pane }); })
        .child("↔").child(dotOf(partner)).child(div().min_w(0).truncate().child(`${partner.name} · ${partner.status}`))))
      .when(kids.length > 0, el => el.child(h_flex().gap(4).items_center().text_size(12).text_color(t.dim)
        .children(kids.map(dotOf)).child(`${kids.length} agent${kids.length === 1 ? "" : "s"}`)))
      .when(Boolean(detail) && detail !== a.space_name && !task, // hcx agents: the pane title only repeats the task
        el => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(detail)));
  }

  render() {
    const t = theme();
    const byPane = new Map(panes().map(p => [p.pane, p]));
    const repoOf = a => {
      const cwd = byPane.get(a.pane)?.cwd;
      return this.repos.get(cwd) ?? base(cwd) ?? "";
    };
    const all = agents();
    const termBy = new Map(terminals().map(x => [x.address, x]));
    const labelsOf = a => termBy.get(a.address)?.labels ?? {};
    // coordinator address for an agent: its hcx label, else its core parent
    const coordOf = a => labelsOf(a)["herdr.coordinator"] ?? termBy.get(a.address)?.parent ?? null;
    const assocOf = a => {
      const labels = labelsOf(a), task = labels["herdr.task"], coord = coordOf(a);
      const mine = [];
      for (const b of all) if (b !== a && coordOf(b) === a.address) mine.push(b); // a is a coordinator
      const pa = task ? all.find(b => b !== a && labelsOf(b)["herdr.task"] === task && coordOf(b) === coord) : null;
      const partner = pa && { pane: pa.pane, status: pa.status, name: termBy.get(pa.address)?.name ?? pa.pane_name ?? pa.address };
      return { labels, partner, kids: mine, name: labels["herdr.role"] ? termBy.get(a.address)?.name : null, key: task ? `${coord}/${task}` : mine.length ? `c/${a.address}` : null };
    };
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
          .children(list.map(a => this.card(t, a, byPane.get(a.pane), repoOf(a), assocOf(a))))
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
