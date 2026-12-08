// cmd-shift-g: jump to the always-on PR dashboard: tab "PRs" (mod pr-hub) in space "reviews". Made on first use.
// The review tabs (#123) from pr-hub's pr-review land in the same space.
import { View, div } from "gpui-kit";
import { checking, closeOverlay, exec, home, notify, props, run, spaces } from "herdr";

const SPACE = "reviews", TAB = "PRs";

const doJson = async (cmd, args) => {
  const r = await exec("herdr-app", ["do", cmd, JSON.stringify(args)], { timeout: 15000 });
  try { const d = JSON.parse(r.stdout); return d.error ? null : d; } catch { return null; }
};

async function go() {
  let sp = spaces().find((s) => s.name === SPACE);
  let spaceId = sp?.id;
  if (!spaceId) {
    const made = await doJson("space.new", { name: SPACE, folder: home(), focus: false });
    spaceId = made?.space;
    if (!spaceId) return notify({ title: "PR hub", body: `Could not make the ${SPACE} space`, level: "error" });
  }
  let tab = spaces().find((s) => s.id === spaceId)?.tabs.find((t) => t.name === TAB);
  let tabId = tab?.id;
  if (!tabId) {
    const made = await doJson("tab.new", { space: spaceId, name: TAB, mod: "pr-hub" });
    tabId = made?.tab;
    if (!tabId) return notify({ title: "PR hub", body: "Could not make the PRs tab", level: "error" });
    run("tab.move", { id: tabId, index: 1 }); // dashboard first, review tabs after it
  }
  run("space.select", { id: spaceId });
  run("tab.select", { id: tabId });
  // hand the keyboard to the hub so vim keys work without a click; detached so it outlives this popup, twice in case the tab is slow to show
  exec("sh", ["-c", "(sleep 0.3; herdr-app do pr-hub.focus; sleep 0.8; herdr-app do pr-hub.focus) >/dev/null 2>&1 &"], { timeout: 5000 }).catch(() => {});
}

export default class PRHubGo extends View {
  init(_props, cx) {
    if (checking()) return;
    const overlay = props().overlay;
    cx.spawn(async (cx) => { try { await go(); } finally { closeOverlay(overlay); } });
  }
  render() {
    return div().size(0);
  }
}
