// nvim-panel: toggle your own nvim (your config, your keys) in a right-hand
// pane of the current tab. One nvim per tab, rooted at the git repo of the
// focused terminal (else its folder). Closing the panel parks nvim (it keeps
// running, same buffers); `:q` really quits it, and the next toggle starts a
// fresh one. Bound to cmd-e as `mod.open:nvim-panel` (an overlay that does
// its work in init() and closes itself).

import { View, div } from "gpui-kit";
import { checking, closeOverlay, exec, focused, hc, notify, panes, props, run, setShared, shared, terminals } from "herdr";

const LABEL = "nvim-panel.tab";

// The tab's live nvim terminal (shown in a pane or parked), or null.
const nvimOf = (tab) =>
  terminals().find((t) => t.state === "live" && t.labels?.[LABEL] === tab) ?? null;
const paneOf = (terminal) => panes().find((p) => p.terminal === terminal) ?? null;

async function until(cx, test, ms = 3000) {
  for (let waited = 0; waited < ms; waited += 80) {
    const v = test();
    if (v) return v;
    await cx.sleep(80);
  }
  return test();
}

// Walk focus to the tab's right-most pane so the split lands at the edge.
async function toRightEdge(cx) {
  for (let i = 0; i < 8; i++) {
    const before = focused()?.pane;
    run("pane.go", { direction: "right" });
    await cx.sleep(120);
    if (focused()?.pane === before) return;
  }
}

async function folderOf(cwd) {
  if (!cwd) return null;
  const r = await exec("git", ["rev-parse", "--show-toplevel"], { cwd }).catch(() => null);
  const top = r && r.code === 0 ? r.stdout.trim() : "";
  return top || cwd;
}

async function toggle(cx) {
  const f = focused();
  if (!f?.tab) return notify({ title: "nvim panel", body: "Open a tab first.", level: "warning" });
  const tab = f.tab;
  const memory = () => shared("nvim-panel.prev") ?? {};
  const nv = nvimOf(tab);
  const shown = nv ? paneOf(nv.address) : null;

  if (nv && shown) {
    // Close: park nvim, hand the keyboard back to where you were.
    run("terminal.park", { terminal: nv.address });
    const prev = memory()[tab];
    await until(cx, () => !paneOf(nv.address), 2000);
    if (prev && panes().some((p) => p.pane === prev)) run("pane.focus", { pane: prev });
    return;
  }

  // Open: remember where focus was, go to the right edge, then bring nvim up.
  if (f.pane) setShared("nvim-panel.prev", { ...memory(), [tab]: f.pane });
  const folder = await folderOf(f.cwd);
  await toRightEdge(cx);

  if (nv) {
    run("terminal.keep", { terminal: nv.address, place: "right" });
    const p = await until(cx, () => paneOf(nv.address), 3000);
    if (p) run("pane.focus", { pane: p.pane });
    return;
  }

  const known = new Set(terminals().map((t) => t.address));
  run("terminal.open", { argv: ["nvim"], ...(folder ? { folder } : {}), place: "right" });
  const created = await until(cx, () => terminals().find((t) => !known.has(t.address)), 4000);
  if (!created) return notify({ title: "nvim panel", body: "nvim didn't start.", level: "error" });
  await hcLabel(created.address, tab);
  const p = await until(cx, () => paneOf(created.address), 2000);
  if (p) run("pane.focus", { pane: p.pane });
}

async function hcLabel(address, tab) {
  await hc(["label", address, `${LABEL}=${tab}`]).catch(() => null);
}

export default class NvimPanel extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await toggle(cx);
      } catch (e) {
        notify({ title: "nvim panel", body: String(e?.message ?? e), level: "error" });
      }
      closeOverlay(props().overlay);
    });
  }
  render() {
    return div().size(0);
  }
}
