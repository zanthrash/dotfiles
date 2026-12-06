// ctrl-l -> focus the pane to the right.
// nav-left/right/up/down are identical except DIRECTION: a mod can't import
// another mod's files, and mod.open takes no arguments, so each key needs its own.
// In nvim: forward the key (your smart-splits mapping hands off to Herdr's
// pane.go at nvim's edge). Anywhere else: move Herdr's pane focus directly.
import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, panes, props, run, terminals } from "herdr";

const STEP = 1;
const DIRECTION = "right";
const KEY = { left: "h", down: "j", up: "k", right: "l" }[DIRECTION];

function isNvim(terminal) {
  const t = terminals().find((x) => x.address === terminal);
  const name = t?.foreground?.name ?? t?.argv?.[0] ?? "";
  return /^n?vim$/.test(String(name).split("/").pop());
}

function navigate() {
  const f = focused();
  if (!f?.pane) return;
  const pane = panes().find((p) => p.pane === f.pane);
  if (pane?.terminal && isNvim(pane.terminal)) {
    run("terminal.send_key", { keys: "ctrl-" + KEY, terminal: pane.terminal });
    return;
  }
  if (pane?.zoomed) {
    // Zoomed: the tab's panes form one line; left/up = previous, right/down = next.
    // pane.focus keeps the zoom. No wrap at the ends.
    const list = panes().filter((p) => p.tab === pane.tab);
    const next = list[list.findIndex((p) => p.pane === pane.pane) + STEP];
    if (next) run("pane.focus", { pane: next.pane });
    return;
  }
  run("pane.go", { direction: DIRECTION });
}

export default class Nav extends View {
  init(_props, cx) {
    if (checking()) return;
    navigate();
    closeOverlay(props().overlay);
  }
  render() {
    return div().size(0);
  }
}
