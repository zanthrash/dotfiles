// New worktree: pick a repo (from your roots, shown with full path), pick the base branch from a fuzzy list,
// name the worktree (any valid branch name), choose what to open in it, create. Never starts ticket work.
// Keys: type to filter, Up/Down choose, Enter moves on, Enter on the name creates, Esc closes.
// Roots: ~/.config/herdr-app/worktree-creator.json  {"roots": ["~/work", "~/play", "~/spike"]} (optional; these are the defaults).
// All git/wt work is done by ticket-lab/bin/new-worktree, so this file is only the view.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { exec, theme, home, notify, props, closeOverlay, pickFolder } from "herdr";
import { parseRoots, parseNode, expandHome, abbreviateHome, rankRepos, baseRows, quickNameProblem, spaceName } from "./logic.js";

const HOME = home();
const CLI = props()?.cli ?? `${HOME}/dotfiles/ticket-lab/bin/new-worktree`;
// Herdr's exec may not see node (fnm paths are per-shell), so add the usual install dirs.
// Set "node" in ~/.config/herdr-app/worktree-creator.json to use a specific node.
let NODE = null;
const node = (args, opts) => NODE ? exec(NODE, [CLI, ...args], opts)
  : exec("sh", ["-c", 'PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/share/fnm/aliases/default/bin:$PATH" exec node "$@"', "sh", CLI, ...args], opts);
const cli = async (args, opts) => {
  const r = await node(args, opts);
  let d = null;
  try { d = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { /* not json */ }
  if (r.code === 127 || (!d && /not found/i.test(r.stderr))) throw new Error('node not found. Set "node": "/path/to/node" in ~/.config/herdr-app/worktree-creator.json');
  if (r.code !== 0 || !d || d.error) { const e = new Error(d?.error ?? (r.stderr || "new-worktree failed").trim().split("\n").pop()); e.code = d?.code; e.path = d?.path; throw e; }
  return d;
};

async function loadRoots() {
  const r = await exec("cat", [`${HOME}/.config/herdr-app/worktree-creator.json`], { timeout: 3000 });
  const text = r.code === 0 ? r.stdout : "";
  NODE = parseNode(text);
  return parseRoots(text).map((p) => expandHome(p, HOME));
}

// Main checkouts one level under each root (a `.git` directory, so linked worktrees are not listed).
async function listRepos(roots, extra) {
  const script = 'for r in "$@"; do for d in "$r"/*/; do [ -d "${d}.git" ] && printf "%s\\n" "${d%/}"; done; done';
  const r = await exec("sh", ["-c", script, "sh", ...roots], { timeout: 10000 });
  const paths = [...new Set([...r.stdout.split("\n").filter(Boolean), ...extra])];
  return paths.map((p) => ({ path: p, name: p.split("/").pop() }));
}

export default class WorktreeCreator extends View {
  init(_props, cx) {
    this.repos = [];
    this.recent = JSON.parse(localStorage.getItem("recent") ?? "[]");
    this.extra = JSON.parse(localStorage.getItem("extraRepos") ?? "[]");
    this.stage = "repo";       // repo -> base -> name
    this.sel = 0;
    this.repo = null;
    this.bdata = null;         // { default, branches } from the CLI
    this.base = null;          // chosen base row
    this.openMode = "claude";  // claude | shell
    this.busy = false;
    this.error = null;
    this.existing = null;      // worktree path to offer when the name already exists
    this.filter = InputState.new({ placeholder: "Filter repos by path…" });
    this.baseIn = InputState.new({ placeholder: "Filter branches, or type a new base" });
    this.nameIn = InputState.new({ placeholder: "PROJ-123-short-slug, or any branch name" });
    this.filter.on("change", (_e, cx) => { this.sel = 0; cx.notify(); });
    this.baseIn.on("change", (_e, cx) => { this.sel = 0; cx.notify(); });
    this.nameIn.on("change", (_e, cx) => { this.error = null; this.existing = null; cx.notify(); });
    this.filter.on("submit", (_e, cx) => this.pickRow(cx));
    this.baseIn.on("submit", (_e, cx) => this.pickRow(cx));
    this.nameIn.on("submit", (_e, cx) => this.create(cx));
    cx.spawn(async (cx) => { this.roots = await loadRoots(); this.repos = await listRepos(this.roots, this.extra); cx.notify(); });
    this.filter.focus();
  }

  repoRows() { return rankRepos(this.repos, this.recent, this.filter.value()); }
  baseList() { return this.bdata ? baseRows(this.bdata.branches, this.bdata.default, this.baseIn.value()) : []; }
  rows() { return this.stage === "repo" ? this.repoRows() : this.stage === "base" ? this.baseList() : []; }

  pickRow(cx) {
    const row = this.rows()[this.sel];
    if (!row) return;
    this.stage === "repo" ? this.chooseRepo(row, cx) : this.chooseBase(row, cx);
  }

  chooseRepo(r, cx) {
    this.repo = r; this.bdata = null; this.base = null; this.stage = "base"; this.sel = 0; this.error = null;
    this.baseIn.set_value("");
    this.baseIn.focus();
    cx.spawn(async (cx) => {
      try { const d = await cli(["branches", r.path], { timeout: 20000 }); if (this.repo === r) this.bdata = d; }
      catch (e) { if (this.repo === r) this.error = e.message; }
      cx.notify();
    });
    cx.notify();
  }

  chooseBase(b, cx) {
    this.base = b; this.stage = "name"; this.error = null;
    this.nameIn.focus();
    cx.notify();
  }

  back(cx) { // Backspace on an empty filter steps back one stage
    if (this.stage === "base") { this.stage = "repo"; this.sel = 0; this.filter.focus(); cx.notify(); }
    else if (this.stage === "name") { this.stage = "base"; this.sel = 0; this.baseIn.focus(); cx.notify(); }
  }

  async addFolder(cx) {
    const p = await pickFolder({ prompt: "Use this repo" });
    if (!p) return;
    if (!this.extra.includes(p)) { this.extra = [p, ...this.extra]; localStorage.setItem("extraRepos", JSON.stringify(this.extra)); }
    if (!this.repos.some((r) => r.path === p)) this.repos = [{ path: p, name: p.split("/").pop() }, ...this.repos];
    this.chooseRepo(this.repos.find((r) => r.path === p), cx);
  }

  problem() {
    if (!this.repo) return "Choose a repo";
    if (!this.base) return "Choose a branch to start from";
    return quickNameProblem(this.nameIn.value().trim());
  }

  create(cx) {
    if (this.busy) return;
    if (this.stage !== "name") { this.pickRow(cx); return; }
    const why = this.problem();
    if (why) { this.error = why; cx.notify(); return; }
    this.busy = true; this.error = null; this.existing = null; cx.notify();
    const { repo, base, openMode } = this;
    const name = this.nameIn.value().trim();
    cx.spawn(async (cx) => {
      try {
        const out = await cli(["create", repo.path, "--base", base.ref, "--name", name, "--open", openMode, "--space-name", spaceName(repo.name, name)], { timeout: 240000 });
        this.recent = [repo.path, ...this.recent.filter((p) => p !== repo.path)].slice(0, 12);
        localStorage.setItem("recent", JSON.stringify(this.recent));
        notify({ title: `Created ${name}`, body: abbreviateHome(out.path, HOME), level: "success" });
        closeOverlay(props()?.overlay);
      } catch (e) {
        this.error = e.message;
        this.existing = e.code === "branch-exists" ? e.path : null;
        this.busy = false;
        cx.notify();
      }
    });
  }

  async openExisting(cx) {
    const folder = this.existing, name = this.nameIn.value().trim();
    const r = await exec("herdr-app", ["do", "space.new", JSON.stringify({ name: spaceName(this.repo.name, name), folder, argv: ["claude"] })], { timeout: 15000 });
    if (r.code === 0) closeOverlay(props()?.overlay); else { this.error = "Herdr could not open a space there"; cx.notify(); }
  }

  label(t, text) { return div().px(16).pt(10).pb(4).text_size(11).text_color(t.dim).child(text); }

  chip(t, id, text, active, onClick) {
    return div().id(id).px(10).py(3).rounded(5).border(1).text_size(12).cursor_pointer()
      .border_color(active ? t.accent : t.border).text_color(active ? t.accent : t.dim).hover((s) => s.bg(t.hover)).on_click(onClick).child(text);
  }

  listBox(t, id, rows, render, empty) {
    return v_flex().id(id).mx(16).mt(6).h(150).flex_none().overflow_y_scrollbar().rounded(6).border(1).border_color(t.border)
      .children(rows.length ? rows.map(render) : [div().px(10).py(8).text_size(12).text_color(t.dim).child(empty)]);
  }

  render(cx) {
    const t = theme();
    const rows = this.rows();
    if (this.sel >= rows.length) this.sel = Math.max(0, rows.length - 1);
    const problem = this.problem();
    const nameText = this.nameIn.value().trim();
    const ready = this.stage === "name" && !problem && !this.busy;
    const repoLabel = this.repo ? abbreviateHome(this.repo.path, HOME) : "";
    return v_flex().id("worktree-creator").w_full().h(560).bg(t.chrome).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if ((e.key === "down" || e.key === "up") && rows.length) { this.sel = (this.sel + (e.key === "down" ? 1 : rows.length - 1)) % rows.length; cx.notify(); }
        if (e.key === "backspace") {
          const empty = this.stage === "base" ? !this.baseIn.value() : this.stage === "name" ? !this.nameIn.value() : false;
          if (empty) this.back(cx);
        }
      })
      .child(h_flex().px(16).h(40).flex_none().items_center()
        .child(div().text_size(15).font_semibold().child("New worktree"))
        .child(div().flex_1())
        .child(div().px(6).py(2).rounded(5).text_size(11).text_color(t.dim).child("Esc")))
      .child(this.label(t, this.stage === "repo" ? "REPO" : `REPO  ${repoLabel}`))
      .when(this.stage === "repo", (el) => el
        .child(div().px(16).child(Input.new(this.filter)))
        .child(this.listBox(t, "wc-repos", rows, (r, i) => div().id(`repo-${r.path}`).px(10).py(4).cursor_pointer()
          .when(i === this.sel, (d) => d.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.chooseRepo(r, cx))
          .child(div().text_size(13).child(r.name))
          .child(div().text_size(11).text_color(t.dim).child(abbreviateHome(r.path, HOME))),
          this.repos.length ? "No repo matches" : "Looking for repos…"))
        .child(div().px(16).pt(6).child(this.chip(t, "wc-pick", "Pick a folder…", false, (_e, cx) => this.addFolder(cx)))))
      .when(this.stage !== "repo", (el) => el
        .child(this.label(t, this.stage === "base" ? "START FROM" : `START FROM  ${this.base?.name ?? ""}`))
        .when(this.stage === "base", (b) => b
          .child(div().px(16).child(Input.new(this.baseIn)))
          .child(this.listBox(t, "wc-bases", rows, (b2, i) => h_flex().id(`base-${b2.name}`).px(10).py(4).gap(8).items_center().cursor_pointer()
            .when(i === this.sel, (d) => d.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.chooseBase(b2, cx))
            .child(div().flex_1().text_size(13).child(b2.kind === "typed" ? `new base: ${b2.name}` : b2.name))
            .child(div().text_size(11).text_color(t.dim).child(
              [b2.name === this.bdata?.default ? "default" : "", b2.kind === "remote" ? "remote" : "", b2.worktree ? "has worktree" : ""].filter(Boolean).join(" · "))),
            this.bdata ? "No branch matches" : "Reading branches…")))
        .when(this.stage === "name", (n) => n
          .child(this.label(t, "NAME  (any valid branch name; <ticket>-<slug> works well)"))
          .child(div().px(16).child(Input.new(this.nameIn)))
          .child(h_flex().px(16).pt(10).gap(8).items_center()
            .child(div().text_size(11).text_color(t.dim).child("OPEN WITH"))
            .child(this.chip(t, "wc-claude", "claude", this.openMode === "claude", (_e, cx) => { this.openMode = "claude"; cx.notify(); }))
            .child(this.chip(t, "wc-shell", "shell", this.openMode === "shell", (_e, cx) => { this.openMode = "shell"; cx.notify(); }))))
        )
      .child(div().px(16).pt(8).h(48).text_size(12).text_color(this.error ? t.blocked : t.dim)
        .child(this.error ?? (this.stage === "name" && nameText ? (problem ?? `Branch and worktree: ${nameText}, from ${this.base.ref}`) : ""))
        .when(!!this.existing, (d) => d.child(this.chip(t, "wc-open-existing", "Open its worktree", false, (_e, cx) => this.openExisting(cx)))))
      .child(div().flex_1())
      .child(h_flex().px(16).pb(12).gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child(this.busy ? "Creating worktree…" : "Only creates the worktree. Nothing is pushed."))
        .child(div().id("wc-create").px(12).py(5).rounded(6).border(1).border_color(ready ? t.accent : t.border).text_size(13)
          .text_color(ready ? t.accent : t.dim).when(ready, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)))
          .on_click((_e, cx) => this.create(cx)).child("Create")));
  }
}
