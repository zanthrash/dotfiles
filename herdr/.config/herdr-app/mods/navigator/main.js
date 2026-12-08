// Navigator (cmd-p): tree of spaces > tabs > panes with a live-ish screen preview.
// Vim keys: j/k move, h/l fold, gg/G ends, ctrl-d/u half page, / search, Enter go, Esc back/close.
// Search matches names, folders, branches, programs AND recent screen text.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, panes, terminalRows, run, theme, settings, props, closeOverlay, shared, nextCommand } from "herdr";

const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
// Same colors the sidebar uses for each space (shared "space.colors"), else a stable hash.
const KEYS = Object.keys(MARK);
function spaceColor(t, sp) {
  const c = (shared("space.colors") ?? {})[sp.id];
  if (c) return c.startsWith("#") ? c : MARK[c] ?? t[c];
  let h = 0;
  for (const ch of sp.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MARK[KEYS[h % KEYS.length]];
}
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}~./]+/u, "");
// Program pill colors.
const PROG = { claude: "ansi5", codex: "ansi2", nvim: "ansi2", shell: "ansi4", fish: "ansi4", zsh: "ansi4" };
const progColor = (t, p) => MARK[PROG[p?.key]] ?? MARK.ansi4;
const STATUS = { working: "working", blocked: "blocked", done: "done", idle: "idle" };
const LABEL = { working: "working", blocked: "needs you", done: "finished", idle: "idle" };

const PREVIEW_ROWS = 40;

function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return s + "s";
  if (s < 3600) return Math.round(s / 60) + "m";
  if (s < 86400) return Math.round(s / 3600) + "h";
  return Math.round(s / 86400) + "d";
}
const short = (p) => (p ? p.replace(/^\/Users\/[^/]+/, "~") : "");

export default class Navigator extends View {
  init(_props, cx) {
    this.mode = "normal"; // normal | search
    this.filter = "";
    this.at = null; // index in visible rows
    this.pendingG = false;
    this.folded = new Map(); // node id -> true/false (user override)
    this.screen = null; // pane terminal -> lowercase recent text, built on first search
    this.input = InputState.new({ placeholder: "search names, folders, branches, screen text" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      if (this.filter && !this.screen) this.readScreens();
      this.at = 0;
      cx.notify();
    });
    this.handle = cx.focus_handle();
    // The terminal pane behind keeps the keyboard until we take it: retry while the popup mounts (picker needed 600 ms).
    this.handle.focus();
    for (const ms of [150, 600, 1200]) cx.timer.after(ms, () => { if (this.mode === "normal") this.handle.focus(); });
    // commands: "focus", and "key:<name>" = the same handler a key press runs (herdr-app do navigator.key:j; also for keys.json)
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") this.handle.focus();
        else if (c.startsWith("key:")) { this.onKey({ key: c.slice(4), modifiers: {} }, this.rows ?? [], cx); cx.notify(); }
      }
    });
    cx.timer.every(1000, (cx) => cx.notify()); // refresh the preview
  }

  close() {
    closeOverlay(props().overlay);
  }

  rows_of(terminal, n) {
    try {
      const probe = terminalRows(terminal, 0, 1);
      if (!probe) return null;
      const from = Math.max(0, probe.total - n);
      const r = terminalRows(terminal, from, Math.min(128, n));
      if (!r) return null;
      const lines = r.rows.map((row) => row.cells.map((c) => c.text || " ").join("").replace(/\s+$/, ""));
      while (lines.length && !lines[lines.length - 1]) lines.pop();
      return lines;
    } catch {
      return null;
    }
  }

  readScreens() {
    this.screen = new Map();
    for (const p of panes()) {
      if (!p.terminal) continue;
      const l = this.rows_of(p.terminal, 60);
      if (l) this.screen.set(p.terminal, l.join(" ").toLowerCase());
    }
  }

  // Visible tree rows: {kind: space|tab|pane|new, id, depth, ...}
  tree() {
    const f = this.filter.toLowerCase().split(/\s+/).filter(Boolean);
    const ag = new Map(agents().map((a) => [a.pane, a]));
    const allPanes = panes();
    const out = [];
    for (const sp of spaces()) {
      const tabRows = [];
      for (const tb of sp.tabs) {
        let ps = allPanes.filter((p) => p.tab === tb.id).map((p) => ({ p, a: ag.get(p.pane) }));
        if (f.length) {
          ps = ps.filter(({ p }) => {
            const hay = [sp.name, tb.name, p.name, p.title, p.cwd, p.branch, p.program?.name, p.mod, (this.screen && p.terminal && this.screen.get(p.terminal)) || ""].join(" ").toLowerCase();
            return f.every((w) => hay.includes(w));
          });
          if (!ps.length) continue;
        }
        tabRows.push({ tb, ps });
      }
      if (!tabRows.length) continue;
      const quiet = !sp.status;
      const open = f.length ? true : this.folded.has(sp.id) ? !this.folded.get(sp.id) : !quiet || sp.active;
      out.push({ kind: "space", id: sp.id, depth: 0, sp, open, quiet, n: tabRows.reduce((n, t) => n + t.ps.length, 0) });
      if (!open) continue;
      for (const { tb, ps } of tabRows) {
        const topen = f.length ? true : this.folded.has(tb.id) ? !this.folded.get(tb.id) : true;
        out.push({ kind: "tab", id: tb.id, depth: 1, sp, tb, open: topen, n: ps.length });
        if (!topen) continue;
        for (const { p, a } of ps) out.push({ kind: "pane", id: p.pane, depth: 2, sp, tb, p, a });
      }
    }
    if (!f.length) {
      out.push({ kind: "new", id: "new-tab", depth: 0, label: "new tab" });
      out.push({ kind: "new", id: "new-space", depth: 0, label: "new space" });
    }
    return out;
  }

  go(r) {
    if (!r) return;
    this.close();
    if (r.kind === "space") run("space.select", { id: r.id });
    else if (r.kind === "tab") run("tab.select", { id: r.id });
    else if (r.kind === "pane") {
      run("tab.select", { id: r.tb.id });
      run("pane.focus", { pane: r.id });
    } else if (r.id === "new-tab") run("tab.new");
    else run("space.new", { machine: "" });
  }

  startSearch(cx) {
    this.mode = "search";
    this.input.focus();
    cx.notify();
  }
  endSearch(cx) {
    this.mode = "normal";
    this.input.blur();
    this.handle.focus();
    cx.notify();
  }

  onKey(e, rows, cx) {
    const mod = e.modifiers;
    const ch = mod.shift && e.key.length === 1 ? e.key.toUpperCase() : e.key;
    const last = rows.length - 1;
    const move = (to) => {
      this.at = Math.max(0, Math.min(last, to));
      cx.stop_propagation();
      cx.notify();
    };
    const cur = rows[this.at];
    const setFold = (r, shut) => {
      if (r && (r.kind === "space" || r.kind === "tab")) this.folded.set(r.id, shut);
    };

    if (this.mode === "search") {
      if (ch === "escape" || ch === "enter" || ch === "tab" || (mod.control && (ch === "[" || ch === "c"))) {
        this.endSearch(cx); // back to the tree, filter kept; Enter again jumps
        cx.stop_propagation();
      } else if (ch === "down" || (mod.control && (ch === "n" || ch === "j"))) move(this.at + 1);
      else if (ch === "up" || (mod.control && (ch === "p" || ch === "k"))) move(this.at - 1);
      return;
    }

    if (ch === "escape") {
      if (this.filter) {
        this.filter = "";
        this.input.set_value?.("");
        this.at = 0;
        cx.stop_propagation();
        cx.notify();
      } else this.close();
      return;
    }
    if (mod.control && ch === "d") return move(this.at + 10);
    if (mod.control && ch === "u") return move(this.at - 10);
    if (ch === "g") {
      if (this.pendingG) {
        this.pendingG = false;
        return move(0);
      }
      this.pendingG = true;
      cx.timer.after(600, () => (this.pendingG = false));
      cx.stop_propagation();
      return;
    }
    this.pendingG = false;
    if (ch === "j" || ch === "down") return move(this.at + 1);
    if (ch === "k" || ch === "up") return move(this.at - 1);
    if (ch === "G") return move(last);
    if (ch === "enter") {
      this.go(cur);
      cx.stop_propagation();
      return;
    }
    if (ch === "l" || ch === "right") {
      if (cur && !cur.open && (cur.kind === "space" || cur.kind === "tab")) setFold(cur, false);
      else return move(this.at + 1);
      cx.stop_propagation();
      return cx.notify();
    }
    if (ch === "h" || ch === "left") {
      if (cur && cur.open && (cur.kind === "space" || cur.kind === "tab")) setFold(cur, true);
      else {
        // go to the parent
        for (let i = this.at - 1; i >= 0; i--) if (rows[i].depth < cur.depth) return move(i);
        return;
      }
      cx.stop_propagation();
      return cx.notify();
    }
    if (ch === "/") {
      this.startSearch(cx);
      cx.stop_propagation();
      return;
    }
    if (mod.control && ch === "x" && (cur?.kind === "tab" || cur?.kind === "pane")) {
      run("tab.close", { id: cur.tb.id }); // stays open; the tree refreshes
      cx.stop_propagation();
      cx.notify();
    }
  }

  glyph(t, st) {
    const c = st === "working" ? t.working : st === "blocked" ? t.blocked : st === "done" ? t.done : st === "idle" ? t.idle : t.dim;
    return div().w(16).flex_none().text_size(15).font_bold().text_color(c).child(st === "working" ? "◐" : st === "idle" ? "○" : st ? "●" : "·");
  }

  preview(t, r) {
    const mono = settings().font_family;
    if (!r || r.kind === "new") return div().p(16).text_color(t.dim).child("");
    let p = r.p;
    if (!p) {
      const tab = r.tb ?? r.sp.tabs.find((x) => x.active) ?? r.sp.tabs[0];
      p = panes().find((x) => x.tab === tab?.id && x.terminal);
    }
    const a = r.a ?? (p ? agents().find((x) => x.pane === p.pane) : null);
    const st = a?.status ?? p?.status;
    const stc = t[st] ?? t.dim;
    const lines = p?.terminal ? this.rows_of(p.terminal, PREVIEW_ROWS) : null;
    const title = p ? clean(p.name || p.title) || p.program?.name || p.mod || p.pane : r.sp.name;
    const sc = spaceColor(t, r.sp);
    return v_flex().flex_1().min_w(0).h_full()
      .child(
        v_flex().flex_none().px(16).pt(14).pb(12).gap(6).bg(t.raised ?? t.surface).border_b(1).border_color(t.border)
          .child(
            h_flex().gap(10).items_center()
              .child(this.glyph(t, st))
              .child(div().flex_1().truncate().text_size(17).font_bold().text_color(t.foreground).child(title))
              .when(st, (el) => el.child(div().px(8).py(2).rounded(10).text_size(12).font_semibold().text_color(stc).border_1().border_color(stc).child(LABEL[st] + (a?.since ? " · " + ago(a.since) : "")))),
          )
          .child(
            h_flex().gap(8).items_center().text_size(13)
              .child(div().px(7).py(1).rounded(5).font_semibold().text_color("#ffffff").bg(sc).child(r.sp.name))
              .when(p?.program, (el) => el.child(div().px(7).py(1).rounded(5).font_semibold().text_color(progColor(t, p.program)).border_1().border_color(progColor(t, p.program)).child(p.program.name)))
              .when(p?.branch, (el) => el.child(div().text_color(t.ansi2 ?? t.accent).child("⎇ " + p.branch))),
          )
          .child(div().text_size(12.5).text_color(t.muted).truncate().child(short(p?.cwd))),
      )
      .child(
        v_flex().flex_1().min_h(0).overflow_hidden().px(16).py(10).bg(t.background).font_family(mono).text_size(12).text_color(t.foreground)
          .children(lines ? lines.slice(-PREVIEW_ROWS).map((l) => div().whitespace_nowrap().child(l || " ")) : [div().text_color(t.dim).child(p?.mod ? "mod pane: " + p.mod : "no preview")]),
      );
  }

  render() {
    const t = theme();
    const rows = this.tree();
    this.rows = rows; // for the key: command
    if (this.at === null) {
      const i = rows.findIndex((r) => r.kind === "pane" && r.p.focused);
      this.at = i >= 0 ? i : 0;
    }
    this.at = Math.max(0, Math.min(this.at, rows.length - 1));
    const sel = rows[this.at];
    const H = 32;
    const listH = 560;
    const top = Math.max(0, Math.min(this.at * H - listH / 2, rows.length * H - listH));

    const row = (r, i) => {
      const on = i === this.at;
      const sc = spaceColor(t, r.sp ?? { id: "", name: "" });
      const base = h_flex().id("nv-" + r.kind + r.id).h(H).pl(8 + r.depth * 20).pr(10).gap(8).items_center().rounded(6).text_size(14)
        .when(on, (el) => el.bg(t.selected ?? t.hover).border_l(3).border_color(r.kind === "new" ? t.accent : sc))
        .when(!on, (el) => el.border_l(3).border_color("#00000000"))
        .hover((s) => s.bg(t.hover))
        .on_click(() => this.go(r));
      const arrow = (open) => div().w(12).flex_none().text_size(11).text_color(t.accent).child(open ? "▾" : "▸");
      if (r.kind === "space") {
        const letter = [...r.sp.name][0]?.toUpperCase() ?? "?";
        return base.text_color(r.quiet ? t.muted : t.foreground).font_bold()
          .child(arrow(r.open))
          .child(h_flex().size(20).flex_none().rounded(5).bg(sc).items_center().justify_center().text_size(11).font_bold().text_color("#ffffff").child(letter))
          .child(div().flex_1().truncate().child(r.sp.name))
          .child(this.glyph(t, r.sp.status))
          .child(div().w(18).text_size(12).text_color(t.muted).child(String(r.n)));
      }
      if (r.kind === "tab")
        return base.text_color(t.foreground).font_medium()
          .child(arrow(r.open))
          .child(div().flex_1().truncate().child("tab " + r.tb.name))
          .child(this.glyph(t, r.tb.status))
          .child(div().w(18).text_size(12).text_color(t.muted).child(String(r.n)));
      if (r.kind === "pane") {
        const p = r.p;
        const pc = progColor(t, p.program);
        return base.text_color(t.foreground)
          .child(this.glyph(t, r.a?.status ?? p.status))
          .child(div().flex_1().truncate().child(clean(p.name || p.title) || p.program?.name || p.mod))
          .when(p.focused, (el) => el.child(div().px(6).rounded(8).text_size(11).font_bold().text_color(t.background).bg(t.done).child("here")))
          .child(div().px(7).py(1).rounded(5).text_size(11.5).font_semibold().text_color(pc).bg(t.hover).child(p.program?.name ?? ""));
      }
      return base.text_color(t.accent).font_medium().child(div().w(16).child("+")).child(r.label);
    };

    const KEYS_N = [["j/k", "move"], ["h/l", "fold"], ["gg/G", "ends"], ["/", "search"], ["enter", "go"], ["ctrl-x", "close tab"], ["esc", "close"]];
    const KEYS_S = [["enter/esc", "back to tree"], ["↑/↓", "move"]];
    const legend = h_flex().flex_wrap().gap_x(18).gap_y(6).items_center().children(
      (this.mode === "search" ? KEYS_S : KEYS_N).map(([k, l]) =>
        h_flex().gap(6).items_center()
          .child(div().px(7).py(2).rounded(5).bg(t.hover).border_1().border_color(t.border).text_size(12.5).font_semibold().text_color(t.foreground).child(k))
          .child(div().text_size(13).text_color(t.muted).child(l))));
    return v_flex()
      .id("navigator")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(13)
      .on_key_down((e, cx) => this.onKey(e, rows, cx))
      .child(
        h_flex().h(34).flex_none().px(10).gap(8).items_center().rounded(8).border_1()
          .border_color(this.mode === "search" ? t.accent : t.border).bg(t.background)
          .child(div().text_color(t.accent).font_bold().text_size(15).child("/"))
          .child(this.mode === "search" ? Input.new(this.input).flex_1().h_full().text_size(14).text_color(t.foreground) : div().flex_1().text_size(14).text_color(t.muted).truncate().child(this.filter || "press / to search"))
          .child(div().text_size(12).font_semibold().text_color(t.accent).child(rows.filter((r) => r.kind === "pane").length + " panes")),
      )
      .child(
        h_flex().flex_1().min_h(0).gap(12)
          .child(
            v_flex().id("nv-list").w(420).flex_none().h(listH).overflow_hidden().rounded(8).border_1().border_color(t.border).bg(t.background)
              .child(v_flex().mt(-top).p(4).children(rows.map(row))),
          )
          .child(div().flex_1().min_w(0).h(listH).rounded(8).border_1().border_color(t.border).overflow_hidden().child(this.preview(t, sel))),
      )
      .child(legend);
  }
}
