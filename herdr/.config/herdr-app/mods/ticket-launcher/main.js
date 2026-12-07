// New ticket worktree: pick a repo, pick the branch to start from (default: the repo's default branch),
// name it <ticket>-<slug>. Makes the worktree with `wt` and opens a Herdr space with Claude in it,
// which starts by proposing intent and plan (nothing is changed or pushed until you approve).
// Keys: type to filter repos, Up/Down choose, Enter moves on. Enter on the name creates. Esc closes.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { exec, theme, home, notify, props, closeOverlay } from "herdr";
import { validateName, rankRepos } from "./logic.js";
import { startTicket, defaultBranch } from "./flow.js";

const ROOTS = () => (props()?.roots ?? [`${home()}/work`]);
const run = (cmd, args, opts) => exec(cmd, args, opts);

async function newSpace(args) {
  const r = await exec("herdr-app", ["do", "space.new", JSON.stringify(args)], { timeout: 15000 });
  try { const d = JSON.parse(r.stdout); return d.error ? null : d; } catch { return null; }
}

// Main checkouts one level under each root (a `.git` directory, so worktrees are not listed).
async function listRepos() {
  const script = 'for r in "$@"; do for d in "$r"/*/; do [ -d "${d}.git" ] && printf "%s\\n" "${d%/}"; done; done';
  const r = await exec("sh", ["-c", script, "sh", ...ROOTS()], { timeout: 10000 });
  return r.stdout.split("\n").filter(Boolean).map((p) => ({ path: p, name: p.split("/").pop() }));
}

export default class TicketLauncher extends View {
  init(_props, cx) {
    this.repos = [];
    this.recent = JSON.parse(localStorage.getItem("recent") ?? "[]");
    this.sel = 0;
    this.repo = null;          // chosen { path, name }
    this.baseTouched = false;
    this.busy = false;
    this.error = null;
    this.filter = InputState.new({ placeholder: "Filter repos…" });
    this.base = InputState.new({ placeholder: "Branch to start from" });
    this.nameIn = InputState.new({ placeholder: "PROJ-123-short-slug" });
    this.filter.on("change", (_e, cx) => { this.sel = 0; cx.notify(); });
    this.base.on("change", (_e, cx) => { this.baseTouched = true; cx.notify(); });
    this.nameIn.on("change", (_e, cx) => { this.error = null; cx.notify(); });
    this.filter.on("submit", (_e, cx) => { const r = this.ranked()[this.sel]; if (r) this.choose(r, cx); });
    this.base.on("submit", () => this.nameIn.focus());
    this.nameIn.on("submit", (_e, cx) => this.create(cx));
    cx.spawn(async (cx) => { this.repos = await listRepos(); cx.notify(); });
    this.filter.focus();
  }

  ranked() { return rankRepos(this.repos.map((r) => r.name), this.recent, this.filter.value()).map((n) => this.repos.find((r) => r.name === n)); }

  choose(r, cx) {
    this.repo = r;
    this.baseTouched = false;
    this.base.set_value("main");
    cx.spawn(async (cx) => {
      const d = await defaultBranch(run, r.path);
      if (this.repo === r && !this.baseTouched) { this.base.set_value(d); this.baseTouched = false; cx.notify(); }
    });
    this.base.focus();
    cx.notify();
  }

  problem() {
    if (!this.repo) return "Choose a repo";
    if (!this.base.value().trim()) return "Choose a branch to start from";
    return validateName(this.nameIn.value().trim());
  }

  create(cx) {
    if (this.busy) return;
    const why = this.problem();
    if (why) { this.error = why; cx.notify(); return; }
    this.busy = true; this.error = null; cx.notify();
    const { repo } = this;
    const name = this.nameIn.value().trim();
    cx.spawn(async (cx) => {
      try {
        const path = await startTicket({ run, newSpace, repo: repo.path, repoName: repo.name, base: this.base.value().trim(), name });
        this.recent = [repo.name, ...this.recent.filter((n) => n !== repo.name)].slice(0, 12);
        localStorage.setItem("recent", JSON.stringify(this.recent));
        notify({ title: `Started ${name}`, body: path.replace(home(), "~"), level: "success" });
        closeOverlay(props()?.overlay);
      } catch (e) {
        this.error = String(e.message ?? e);
        this.busy = false;
        cx.notify();
      }
    });
  }

  label(t, text) { return div().px(16).pt(10).pb(4).text_size(11).text_color(t.dim).child(text); }

  render(cx) {
    const t = theme();
    const list = this.ranked();
    if (this.sel >= list.length) this.sel = Math.max(0, list.length - 1);
    const problem = this.problem();
    const nameText = this.nameIn.value().trim();
    const ready = !problem && !this.busy;
    return v_flex().id("ticket-launcher").w_full().h(520).bg(t.chrome).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") {
          const n = this.ranked().length;
          if (n) { this.sel = (this.sel + (e.key === "down" ? 1 : n - 1)) % n; cx.notify(); }
        }
      })
      .child(h_flex().px(16).h(40).flex_none().items_center()
        .child(div().text_size(15).font_semibold().child("New ticket worktree"))
        .child(div().flex_1())
        .child(div().px(6).py(2).rounded(5).text_size(11).text_color(t.dim).child("Esc")))
      .child(this.label(t, "REPO"))
      .child(div().px(16).child(Input.new(this.filter)))
      .child(v_flex().id("tl-list").mx(16).mt(6).h(150).flex_none().overflow_y_scrollbar().rounded(6).border(1).border_color(t.border)
        .children(list.length ? list.map((r, i) => div().id(`repo-${r.name}`).px(10).py(4).text_size(13).cursor_pointer()
          .text_color(this.repo === r ? t.accent : t.foreground)
          .when(i === this.sel, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(r, cx)).child(r.name))
          : [div().px(10).py(8).text_size(12).text_color(t.dim).child(this.repos.length ? "No repo matches" : "Looking for repos…")]))
      .child(this.label(t, this.repo ? `START FROM (in ${this.repo.name})` : "START FROM"))
      .child(div().px(16).child(Input.new(this.base)))
      .child(this.label(t, "NAME  <ticket>-<slug>"))
      .child(div().px(16).child(Input.new(this.nameIn)))
      .child(div().px(16).pt(6).h(34).text_size(12)
        .text_color(this.error ? t.blocked : t.dim)
        .child(this.error ?? (nameText ? (problem ?? `Branch and worktree: ${nameText}`) : "")))
      .child(div().flex_1())
      .child(h_flex().px(16).pb(12).gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(this.busy ? "Creating worktree and starting Claude…" : "Claude starts by proposing a plan; nothing is changed or pushed until you approve."))
        .child(div().id("tl-create").px(12).py(5).rounded(6).border(1).border_color(ready ? t.accent : t.border).text_size(13)
          .text_color(ready ? t.accent : t.dim).when(ready, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
          .on_click((_e, cx) => this.create(cx)).child("Create")));
  }
}
