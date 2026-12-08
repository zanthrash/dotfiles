// PR hub: your pull requests across the work org or your personal account, like gh-dash, inside Herdr.
// Tabs: Needs you (review requested + new commits since my review) | Reviewed | My PRs | Involved | Search.
// Selected row shows its actions: Review (Claude /pr-review in a throwaway checkout), Open (browser), Worktree (the branch).
// Keys: s sort, g group (per tab, remembered), j/k move, h/l or 1-4 tabs, e review, o open, t worktree, r refresh, w account, / search (Enter = live GitHub search).
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, props, closeOverlay, checking, nextCommand, exec, appHome, window as win } from "herdr";
import { ACCOUNTS, TABS, loadAll, tabLists, searchPRs, derive, findClone, age } from "./data.js";
import { a11y, ensure, mix } from "./contrast.js";
import { SORTS, GROUPS, arrange } from "./sort.js";
import { openWeb, review, cloneRepo, worktree } from "./actions.js";

// type scale (px): headers 20, body 16, small 14
const T = { head: 20, body: 16, small: 14, num: 18 }; // num: PR numbers and group headers
// row columns (px), same on every row so everything lines up
const COL = { repo: 200, num: 88, age: 52, size: 150, author: 220, review: 168, ci: 120, unresolved: 132 };

const keyOf = (pr) => `${pr.repository.nameWithOwner}#${pr.number}`;
const tint = (c, a) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c + a : c);

export default class PRHub extends View {
  init(_props, cx) {
    this.acctId = localStorage.getItem("acct") ?? ACCOUNTS[0].id;
    if (!ACCOUNTS.some((a) => a.id === this.acctId)) this.acctId = ACCOUNTS[0].id;
    this.tab = localStorage.getItem("tab") ?? "needs";
    if (!TABS.some((t) => t.id === this.tab)) this.tab = "needs";
    this.data = {};          // account id -> { sections, error, at, loading }
    this.paths = {};         // repo -> local path | null (not cloned) | undefined (unknown yet)
    this.remembered = JSON.parse(localStorage.getItem("paths") ?? "{}");
    this.view = JSON.parse(localStorage.getItem("view") ?? "{}"); // tab id -> { sort, group }
    this.selected = null;
    this.filter = "";
    this.search = null;      // { text, results, error, loading } after Enter in the box
    this.flat = [];
    this.inputFocused = false;
    this.input = InputState.new({ placeholder: "Filter this tab (title, repo, author, branch, #)   Enter: search all of GitHub" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); if (!this.filter) this.search = null; cx.notify(); });
    this.input.on("focus", () => { this.inputFocused = true; });
    this.input.on("blur", () => { this.inputFocused = false; });
    this.input.on("submit", (_e, cx) => this.runSearch(cx));
    this.handle = cx.focus_handle();
    if (checking()) return;
    exec("sh", [`${appHome()}/mods/pr-hub/pr-sweep`], { timeout: 120000 }).catch(() => {}); // orphaned pr-<n> review checkouts
    // as a tab (not a dialog): take the keyboard when shown, and again when pane.go / the tab gives it
    if (!props()?.overlay) {
      cx.timer.after(400, () => this.handle.focus());
      // commands: "focus", and "key:<name>" = the same handler a key press runs (herdr-app do pr-hub.key:j; also for keys.json)
      cx.spawn(async (cx) => {
        for (;;) {
          const c = await nextCommand();
          if (c === "focus") this.handle.focus();
          else if (c.startsWith("key:")) { this.onKey({ key: c.slice(4) }, cx); cx.notify(); }
        }
      });
    }
    this.refresh(cx);
    cx.timer.every(120000, (cx) => { if (win()?.visible !== false) this.refresh(cx); });
  }

  get acct() { return ACCOUNTS.find((a) => a.id === this.acctId); }

  refresh(cx, force = false) {
    const a = this.acct, d = (this.data[a.id] ??= {});
    if (d.loading || (!force && d.at && Date.now() - d.at < 30000)) return;
    d.loading = true; cx.notify();
    cx.spawn(async (cx) => {
      try { d.sections = await loadAll(a); d.error = null; d.at = Date.now(); }
      catch (e) { d.error = String(e?.message ?? e); }
      d.loading = false; cx.notify();
      await this.resolvePaths(a, Object.values(d.sections ?? {}).flat(), cx);
    });
  }

  async resolvePaths(a, prs, cx) {
    for (const repo of new Set(prs.map((p) => p.repository.nameWithOwner))) {
      if (this.paths[repo] !== undefined) continue;
      this.paths[repo] = (await findClone(repo, a, this.remembered[repo])) ?? null;
    }
    cx.notify();
  }

  runSearch(cx) {
    const text = this.input.value().trim();
    if (!text) { this.search = null; cx.notify(); return; }
    const a = this.acct, s = (this.search = { text, loading: true });
    this.selected = null; cx.notify();
    cx.spawn(async (cx) => {
      try { s.results = await searchPRs(a, text); } catch (e) { s.error = String(e?.message ?? e); }
      s.loading = false; cx.notify();
      if (s.results) await this.resolvePaths(a, s.results, cx);
    });
  }

  setAcct(id, cx) {
    this.acctId = id; localStorage.setItem("acct", id);
    this.search = null; this.selected = null; this.refresh(cx); cx.notify();
  }
  setTab(id, cx) {
    this.tab = id; localStorage.setItem("tab", id);
    this.search = null; this.selected = null; cx.notify();
  }
  // sort/group of the shown tab; live search uses Involved's
  viewId() { return this.search ? "involved" : this.tab; }
  curView() { return { sort: "urgency", group: "none", ...this.view[this.viewId()] }; }
  cycle(kind, list, cx) {
    const v = this.curView(), id = this.viewId();
    this.view[id] = { ...v, [kind]: list[(list.findIndex((x) => x.id === v[kind]) + 1) % list.length].id };
    localStorage.setItem("view", JSON.stringify(this.view)); cx.notify();
  }
  stepTab(n, cx) {
    const ids = TABS.map((t) => t.id);
    this.setTab(ids[(ids.indexOf(this.tab) + n + ids.length) % ids.length], cx);
  }

  // ---- actions ----
  async doReview(pr, cx) {
    const repo = pr.repository.nameWithOwner;
    let path = this.paths[repo];
    if (!path) {
      path = await cloneRepo(repo, this.acct);
      if (!path) return;
      this.paths[repo] = path; this.remembered[repo] = path;
      localStorage.setItem("paths", JSON.stringify(this.remembered)); cx.notify();
    }
    await review(pr, this.acct, path);
  }
  async doWorktree(pr, cx) {
    const path = this.paths[pr.repository.nameWithOwner];
    if (!path) return this.doReview(pr, cx).then(() => {}); // not cloned: clone first (then press again)
    await worktree(pr, this.acct, path);
  }
  cur() { return this.flat.find((p) => keyOf(p) === this.selected) ?? null; }

  onKey(e, cx) {
    if (this.inputFocused) {
      if (e.key === "escape" || e.key === "down") { this.input.blur(); this.handle.focus(); }
      return;
    }
    const i = this.flat.findIndex((p) => keyOf(p) === this.selected);
    const move = (n) => { if (this.flat.length) { this.selected = keyOf(this.flat[Math.max(0, Math.min(this.flat.length - 1, (i < 0 ? 0 : i + n)))]); cx.notify(); } };
    const pr = this.cur();
    switch (e.key) {
      case "j": case "down": return move(1);
      case "k": case "up": return move(-1);
      case "l": case "right": return this.stepTab(1, cx);
      case "h": case "left": return this.stepTab(-1, cx);
      case "1": case "2": case "3": case "4": return this.setTab(TABS[Number(e.key) - 1].id, cx);
      case "o": case "enter": if (pr) openWeb(pr); return;
      case "e": if (pr) this.doReview(pr, cx); return;
      case "t": if (pr) this.doWorktree(pr, cx); return;
      case "s": return this.cycle("sort", SORTS, cx);
      case "g": return this.cycle("group", GROUPS, cx);
      case "r": return this.refresh(cx, true);
      case "w": { const n = ACCOUNTS[(ACCOUNTS.findIndex((a) => a.id === this.acctId) + 1) % ACCOUNTS.length]; return this.setAcct(n.id, cx); }
      case "/": this.input.focus(); return;
      case "escape":
        if (this.search || this.filter) { this.input.set_value(""); this.filter = ""; this.search = null; cx.notify(); }
        else if (props()?.overlay) closeOverlay(props().overlay);
        return;
    }
  }

  // ---- pieces ----
  // A fixed-width cell: every row has the same cells in the same order, so columns line up.
  cell(w, child, { right = false } = {}) {
    return h_flex().w(w).flex_none().min_w(0).items_center().when(right, (e) => e.justify_end()).child(child);
  }
  chip(t, text, color, id, { solid = false } = {}) {
    const c = div().id(id).flex_none().px(8).py(2).rounded(5).text_size(T.small).whitespace_nowrap();
    if (solid) return c.font_bold().text_color(ensure(t.background, [color], t.foreground)).bg(color).child(text);
    // tinted chip: nudge the text until it passes AA on the tint over both row backgrounds
    const bgs = [mix(t.popover, color, 0.134), mix(t.selected, color, 0.134)];
    return c.font_medium().text_color(ensure(color, bgs, t.foreground)).bg(tint(color, "22")).child(text);
  }
  btn(t, id, label, onClick, { primary = false } = {}) {
    return div().id(id).flex_none().px(12).py(4).rounded(6).text_size(T.small).font_medium().cursor_pointer()
      .text_color(primary ? t.background : t.muted).bg(primary ? t.accent : "#00000000").border_1().border_color(primary ? t.accent : t.border)
      .hover((s) => s.bg(primary ? t.accent : t.hover).text_color(primary ? t.background : t.foreground))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  row(t, pr) {
    const k = keyOf(pr), d = derive(pr, this.acct.login), sel = k === this.selected;
    const green = t.ansi2;
    const approved = pr.reviewDecision === "APPROVED";
    const bad = d.failing || pr.mergeable === "CONFLICTING" || pr.reviewDecision === "CHANGES_REQUESTED";
    // stripe: red if something blocks it, green if approved, else amber/idle by state
    const stripe = bad ? t.blocked : approved ? green : ({ blocked: t.blocked, working: t.working, done: green, idle: t.idle }[d.tone]);
    const repoName = pr.repository.nameWithOwner.split("/")[1];
    const cloned = this.paths[pr.repository.nameWithOwner];
    const others = d.awaiting.filter((x) => x !== this.acct.login);
    const mine = pr.author?.login === this.acct.login;

    // review state slot (one fixed place): Approved is loud
    let review_ = div();
    if (pr.state === "MERGED") review_ = this.chip(t, "Merged", green, `${k}-st`);
    else if (pr.state === "CLOSED") review_ = this.chip(t, "Closed", t.dim, `${k}-st`);
    else if (approved) review_ = this.chip(t, "✓ Approved", green, `${k}-st`, { solid: true });
    else if (pr.reviewDecision === "CHANGES_REQUESTED") review_ = this.chip(t, "Changes requested", t.blocked, `${k}-st`);
    else if (pr.isDraft) review_ = this.chip(t, "Draft", t.dim, `${k}-st`);
    else if (pr.reviewDecision === "REVIEW_REQUIRED") review_ = this.chip(t, "Review required", t.muted, `${k}-st`);

    let ci = div();
    if (d.checks === "SUCCESS") ci = this.chip(t, "CI passing", green, `${k}-ci`);
    else if (d.failing) ci = this.chip(t, "CI failing", t.blocked, `${k}-ci`);
    else if (d.checks === "PENDING" || d.checks === "EXPECTED") ci = this.chip(t, "CI running", t.working, `${k}-ci`);

    const unresolved = d.unresolved ? this.chip(t, `${d.unresolved} unresolved`, t.working, `${k}-u`) : div();

    const flags = [];
    if (pr.mergeable === "CONFLICTING") flags.push(this.chip(t, "Conflicts", t.blocked, `${k}-x`));
    if (others.length && pr.viewerLatestReview == null) flags.push(div().id(`${k}-w`).flex_none().text_size(T.small).text_color(t.dim).whitespace_nowrap().child(`waiting on ${others.slice(0, 2).join(", ")}${others.length > 2 ? "…" : ""}`));

    return h_flex().id(`row-${k}`).gap(12).px(12).py(8).rounded(8).cursor_pointer().items_stretch()
      .bg(sel ? t.selected : approved ? tint(green, "14") : "#00000000")
      .hover((s) => s.bg(sel ? t.selected : approved ? tint(green, "20") : t.hover))
      .on_click((_e, cx) => { this.selected = k; this.handle.focus(); cx.notify(); })
      .child(div().flex_none().w(5).rounded(3).bg(stripe))
      .child(v_flex().flex_1().min_w(0).gap(6)
        // line 1: where it is, what it is, how old and how big
        .child(h_flex().gap(12).items_center()
          .child(this.cell(COL.repo, div().truncate().text_size(T.small).text_color(t.muted).child(repoName)))
          .child(this.cell(COL.num, div().text_size(T.num).font_medium().text_color(t.foreground).child(`#${pr.number}`)))
          .child(div().flex_1().min_w(0).truncate().text_size(T.body).font_semibold().text_color(t.foreground).child(pr.title))
          .when(d.newCommits, (e) => e.child(this.chip(t, "↻ New commits", t.accent, `${k}-n`, { solid: true })))
          .child(this.cell(COL.age, div().text_size(T.small).text_color(t.muted).child(age(pr.updatedAt)), { right: true }))
          .child(this.cell(COL.size, h_flex().gap(8).text_size(T.small)
            .child(div().text_color(green).child(`+${pr.additions}`))
            .child(div().text_color(t.blocked).child(`−${pr.deletions}`))
            .child(div().text_color(t.dim).child(`${pr.changedFiles}f`)), { right: true })))
        // line 2: who, then the same status slots in the same order on every row
        .child(h_flex().gap(12).items_center()
          .child(this.cell(COL.repo + COL.num + 12, div().truncate().text_size(T.small).text_color(t.muted).child(pr.author?.login ?? "?")))
          .child(this.cell(COL.review, review_))
          .child(this.cell(COL.ci, ci))
          .child(this.cell(COL.unresolved, unresolved))
          .child(h_flex().flex_1().min_w(0).gap(10).items_center().children(flags))
          .when(sel, (e) => e.child(h_flex().flex_none().gap(8)
            // my own PR: no Review (nothing to review), the branch worktree is the main action
            .when(!mine, (e) => e.child(this.btn(t, `rv-${k}`, cloned === null ? "Clone…" : "Review", (cx) => this.doReview(pr, cx), { primary: true })))
            .child(this.btn(t, `op-${k}`, "Open", () => openWeb(pr)))
            .child(this.btn(t, `wt-${k}`, "Worktree", (cx) => this.doWorktree(pr, cx), { primary: mine }))))));
  }

  tabButton(t, tab, count, active, urgent) {
    return h_flex().id(`tab-${tab.id}`).gap(8).px(14).py(10).items_center().cursor_pointer()
      .border_b_2().border_color(active ? t.accent : "#00000000")
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.setTab(tab.id, cx))
      .child(div().text_size(T.body).font_semibold().text_color(active ? t.foreground : t.muted).child(tab.label))
      .when(count != null, (e) => e.child(urgent && count > 0
        ? div().px(8).py(1).rounded(10).text_size(T.small).font_bold().bg(t.accent).text_color(t.background).child(String(count))
        : div().px(8).py(1).rounded(10).text_size(T.small).bg(t.hover).text_color(t.muted).child(String(count))));
  }

  matches(pr, f) {
    return !f || `${pr.title} ${pr.repository.nameWithOwner} ${pr.author?.login} ${pr.headRefName} #${pr.number}`.toLowerCase().includes(f);
  }

  render(cx) {
    const t = a11y(theme()), a = this.acct, d = this.data[a.id] ?? {};
    const f = this.filter.trim().toLowerCase();
    const lists = tabLists(d.sections, a.login);
    const searching = !!this.search;
    const active = searching ? "search" : this.tab;

    let rows = [], empty = "Nothing here";
    if (searching) {
      rows = this.search.results ?? [];
      empty = this.search.loading ? "Searching…" : this.search.error ?? "No pull requests found";
    } else {
      rows = (lists[this.tab] ?? []).filter((p) => this.matches(p, f));
      empty = !d.sections ? (d.error ?? "Loading…") : f ? "No match in this tab" : this.tab === "needs" ? "Nothing needs you right now" : "Nothing here";
    }
    const v = this.curView(), me = a.login;
    const groups = arrange(rows, v.sort, v.group, (p) => derive(p, me));
    this.flat = rows = groups.flatMap((g) => g.rows); // j/k walk this, so headers are skipped
    // always one selected row (it shows its actions): keep the selection if it is still listed, else the first row
    if (rows.length && !rows.some((p) => keyOf(p) === this.selected)) this.selected = keyOf(rows[0]);

    const status = d.error ? d.error : d.loading ? "Loading…" : d.at ? `Updated ${age(new Date(d.at).toISOString())} ago` : "";
    return v_flex().id("pr-hub").track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx))
      .size_full().min_h(0).bg(t.popover).text_size(T.body)
      // header: title, account, refresh
      .child(h_flex().h(56).px(20).gap(16).items_center().flex_none()
        .child(div().text_size(T.head).font_semibold().text_color(t.foreground).child("Pull requests"))
        .child(h_flex().gap(4).children(ACCOUNTS.map((x) =>
          div().id(`acct-${x.id}`).px(12).py(5).rounded(7).text_size(T.body).cursor_pointer()
            .text_color(x.id === a.id ? t.foreground : t.muted).bg(x.id === a.id ? t.selected : "#00000000")
            .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.setAcct(x.id, cx)).child(x.label))))
        .child(div().flex_1().min_w(0).truncate().text_size(T.small).text_color(d.error ? t.blocked : t.dim).child(status))
        .child(this.btn(t, "refresh", "Refresh", (cx) => this.refresh(cx, true))))
      // search
      .child(div().px(20).pb(10).flex_none()
        .child(Input.new(this.input).h(40).px(12).rounded(9).border_1().border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_size(T.body).text_color(t.foreground)))
      // tabs
      .child(h_flex().px(12).flex_none().items_center().border_b_1().border_color(t.border)
        .children(TABS.map((tab) => this.tabButton(t, tab, lists[tab.id].length, active === tab.id, tab.urgent)))
        .when(searching, (e) => e.child(this.tabButton(t, { id: "search", label: `Search: ${this.search.text}` }, this.search.results?.length ?? null, true, false)))
        .child(div().flex_1())
        .child(div().px(8).text_size(T.small).text_color(t.dim).child(`Sort: ${SORTS.find((x) => x.id === v.sort).label} · Group: ${GROUPS.find((x) => x.id === v.group).label}`)))
      // list
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().px(12).py(10).gap(6)
        .when(rows.length === 0, (e) => e.child(div().px(8).py(16).text_size(T.body).text_color(t.dim).child(empty)))
        .children(groups.flatMap((g) => [
          ...(g.label ? [h_flex().px(8).pt(8).pb(2).gap(8).items_center().child(div().text_size(T.num).font_medium().text_color(t.foreground).child(g.label)).child(div().text_size(T.num).font_medium().text_color(t.foreground).child(String(g.rows.length)))] : []),
          ...g.rows.map((p) => this.row(t, p)),
        ])))
      .child(h_flex().h(36).px(20).gap(20).items_center().flex_none().text_size(T.small).text_color(t.dim).border_t_1().border_color(t.border)
        .child("j/k move").child("h/l tabs").child("e review").child("o open").child("t worktree").child("s sort").child("g group").child("w account").child("/ search").child("r refresh"));
  }
}
