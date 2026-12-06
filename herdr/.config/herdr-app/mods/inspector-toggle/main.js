// cmd-shift-i (ranch layout): show the Inspector in the right panel, or hide the panel if it is already showing it.
// Written for this setup (same shape as nav-left). The panel's tab header only knows Files and Changes, hence the key.
import { View, div } from "gpui-kit";
import { checking, closeOverlay, layout, props, run } from "herdr";

const find = (n, id) => {
  if (!n || typeof n !== "object") return null;
  if (n.id === id) return n;
  for (const c of n.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
};

function toggle() {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
  if (!panel || !body?.children?.some((c) => c.id === "inspector")) return; // not the ranch layout
  if (!panel.hidden && body.active === "inspector") { run("layout.hide", { id: "panel" }); return; }
  run("layout.select", { stack: "panel-body", child: "inspector" });
  run("layout.show", { id: "panel" });
}

export default class InspectorToggle extends View {
  init(_props, cx) {
    if (checking()) return;
    toggle();
    closeOverlay(props().overlay);
  }
  render() {
    return div().size(0);
  }
}
