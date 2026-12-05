// Navigation mode (cmd-g): vim keys for panes, tabs and spaces. A key-capturing
// popup with a hint bar. Movement keys stay in the mode; one-shot actions leave.
//
//   h j k l   focus pane          H J K L   swap pane
//   r         resize mode         (h j k l grow/shrink; r or esc returns)
//   n p       next/prev tab       N P       next/prev space
//   1-9       tab N (exits)       c         new tab (exits)
//   v s       split right/down    x close pane   z zoom   e nvim panel (exit)
//   esc enter leave

import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, props, run, theme } from "herdr";

const DIR = { h: "left", j: "down", k: "up", l: "right" };

export default class NavMode extends View {
  init(_props, cx) {
    this.mode = "normal";
    this.handle = cx.focus_handle();
    this.handle.focus();
    // Focus again once the popup has been laid out.
    cx.spawn(async (cx) => {
      await cx.sleep(60);
      this.handle.focus();
    });
  }

  leave() {
    closeOverlay(props().overlay);
  }

  // Run something that must happen after this popup is gone.
  once(fn) {
    fn();
    this.leave();
  }

  key(e, cx) {
    const m = e.modifiers ?? {};
    if (m.control || m.alt || m.platform || m.cmd) return;
    const k = e.key_char && e.key_char.length === 1 ? e.key_char : e.key;
    if (k === "escape" || k === "enter") {
      if (this.mode === "resize" && k === "escape") {
        this.mode = "normal";
        cx.notify();
        return;
      }
      return this.leave();
    }
    if (this.mode === "resize") {
      if (k === "r") {
        this.mode = "normal";
        cx.notify();
      } else if (DIR[k]) run("pane.resize", { direction: DIR[k] });
      return;
    }
    const lower = k.toLowerCase();
    if (DIR[k]) return void run("pane.go", { direction: DIR[k] });
    if (DIR[lower] && k !== lower) return void run("pane.swap", { direction: DIR[lower] });
    switch (k) {
      case "r": this.mode = "resize"; return cx.notify();
      case "n": return void run("tab.next");
      case "p": return void run("tab.prev");
      case "N": return void run("space.next");
      case "P": return void run("space.prev");
      case "v": return this.once(() => run("pane.split", { direction: "right" }));
      case "s": return this.once(() => run("pane.split", { direction: "down" }));
      case "x": return this.once(() => run("pane.close"));
      case "z": return this.once(() => run("pane.zoom"));
      case "c": return this.once(() => run("tab.new"));
      case "e": return this.once(() => run("mod.open", { name: "nvim-panel" }));
      default:
        if (/^[1-9]$/.test(k)) return this.once(() => run("tab.select", { index: Number(k) }));
    }
  }

  render(cx) {
    const t = theme();
    const resize = this.mode === "resize";
    const cap = (k) =>
      div()
        .px(9).py(3).min_w(30)
        .rounded(6).bg(t.raised).border(1).border_color(t.border)
        .text_size(16).font_semibold().text_color(t.foreground)
        .flex().justify_center()
        .child(k);
    const row = (keys, what, kw) =>
      h_flex().gap(10).items_center()
        .child(h_flex().gap(5).w(kw).children(keys.map(cap)))
        .child(div().text_size(16).text_color(t.muted).child(what));
    // kw: width of the key column, so each group's labels line up.
    const group = (title, kw, rows) =>
      v_flex().gap(9).flex_1()
        .child(div().text_size(16).font_semibold().text_color(t.accent).child(title))
        .children(rows.map(([k, w]) => row(k, w, kw)));

    const body = resize
      ? [
          group("Resize the focused pane", 50, [
            [["h"], "move its border left"],
            [["j"], "move its border down"],
            [["k"], "move its border up"],
            [["l"], "move its border right"],
          ]),
          group("Back", 60, [
            [["r"], "back to navigation"],
            [["esc"], "back to navigation"],
          ]),
        ]
      : [
          group("Panes", 168, [
            [["h", "j", "k", "l"], "focus"],
            [["H", "J", "K", "L"], "swap"],
            [["r"], "resize…"],
            [["v"], "split right"],
            [["s"], "split down"],
            [["z"], "zoom"],
            [["x"], "close"],
          ]),
          group("Tabs & spaces", 100, [
            [["n", "p"], "next / prev tab"],
            [["1-9"], "go to tab"],
            [["c"], "new tab"],
            [["N", "P"], "next / prev space"],
          ]),
          group("Other", 66, [
            [["e"], "nvim panel"],
            [["esc"], "exit"],
          ]),
        ];

    return v_flex()
      .id("nav-mode")
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .size_full()
      .p(22)
      .gap(14)
      .child(
        h_flex().justify_between().items_center()
          .child(div().text_size(18).font_semibold().text_color(t.foreground).child(resize ? "Resize" : "Navigate"))
          .child(div().text_size(16).text_color(t.dim).child(resize ? "sticky: keep pressing" : "movement keys stay active")))
      .child(h_flex().gap(24).items_start().children(body));
  }
}
