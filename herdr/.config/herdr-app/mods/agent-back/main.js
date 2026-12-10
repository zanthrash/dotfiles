// cmd-alt-b -> jump back to the agent you were in before this one (the second entry of the sidebar's Recent list).
// Same shape as nav-left. The list is written by sheet-side-ranch/agents.js (shared + localStorage "agents.recent").
import { View, div } from "gpui-kit";
import { agents, checking, closeOverlay, props, run, shared } from "herdr";

function back() {
  let recent = shared("agents.recent");
  if (!Array.isArray(recent)) { try { recent = JSON.parse(localStorage.getItem("agents.recent") ?? "[]"); } catch { recent = []; } }
  const live = new Set(agents().map((a) => a.address));
  const target = recent.slice(1).find((a) => live.has(a));
  if (target) run("agent.focus", { terminal: target });
}

export default class AgentBack extends View {
  init(_props, cx) {
    if (checking()) return;
    back();
    closeOverlay(props().overlay);
  }
  render() {
    return div().size(0);
  }
}
