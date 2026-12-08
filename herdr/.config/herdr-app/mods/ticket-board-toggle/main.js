// Ticket board in the right panel (ranch layout): show it, or hide the panel if it is already showing the board.
// Same shape as inspector-toggle. The panel's tab header only knows Files and Changes, hence the command.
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
  if (!panel || !body?.children?.some((c) => c.id === "tickets")) return; // layout without the tickets block
  if (!panel.hidden && body.active === "tickets") { run("layout.hide", { id: "panel" }); return; }
  run("layout.select", { stack: "panel-body", child: "tickets" });
  run("layout.show", { id: "panel" });
}

export default class TicketBoardToggle extends View {
  init(_props, cx) {
    if (checking()) return;
    toggle();
    closeOverlay(props().overlay);
  }
  render() {
    return div().size(0);
  }
}
