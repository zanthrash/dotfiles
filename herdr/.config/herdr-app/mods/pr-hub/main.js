// PR hub: your pull requests across the work org or your personal account, like gh-dash, inside Herdr.
// Lists: needs my review / reviewed by me (badge when it got new commits) / mine / involved.
// Row actions: Review (Claude /pr-review in a throwaway checkout, "reviews" space), Open (browser), Worktree (the branch).
// Keys: j/k move, e review, o open, t worktree, r refresh, w switch account, / search, enter in search = live GitHub search.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { theme, props, closeOverlay, checking, nextCommand, exec, appHome, window as win } from "herdr";
import { ACCOUNTS, SECTIONS, loadAll, searchPRs, derive, findClone, age } from "./data.js";
import { openWeb, review, cloneRepo, worktree } from "./actions.js";

const keyOf = (pr) => `${pr.repository.nameWithOwner}#${pr.number}`;
const tint = (c, a) => (/^#[0-9a-f]{6}$/i.test(String(c)) ? c + a : c);

export default class PRHub extends View {
  init(_props, cx) {
    this.acctId = localStorage.getItem("acct") ?? ACCOUNTS[0].id;
    if (!ACCOUNTS.some((a) => a.id === this.acctId)) this.acctId = ACCOUNTS[0].id;
    this.data = {};          // account id -> { sections, error, at, loading }
    this.paths = {};         // repo -> local path | null (not cloned) | undefined (unknown yet)
    this.remembered = JSON.parse(localStorage.getItem("paths") ?? "{}");
    this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? "[]"));
    this.selected = null;
    this.filter = "";
    this.search = null;      // { text, results, error, loading } after Enter in the box
    this.flat = [];
    this.inputFocused = false;
    this.input = InputState.new({ placeholder: "Filter (title, repo, author, branch, #)   Enter: search all of GitHub" });
    this.input.on("change", (_e, cx) => { this.filter = this.input.value(); if (!this.filter) this.search = null; cx.notify(); });
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; });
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
    cx.notify();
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
  toggleFold(id, cx) {
    this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id);
    localStorage.setItem("folded", JSON.stringify([...this.folded])); cx.notify();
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
      if (e.key === "escape") { this.input.blur(); this.handle.focus(); }
      else if (e.key === "down") { this.input.blur(); this.handle.focus(); }
      return;
    }
    const i = this.flat.findIndex((p) => keyOf(p) === this.selected);
    const move = (n) => { if (this.flat.length) { this.selected = keyOf(this.flat[Math.max(0, Math.min(this.flat.length - 1, (i < 0 ? 0 : i + n)))]); cx.notify(); } };
    const pr = this.cur();
    switch (e.key) {
      case "j": case "down": return move(1);
      case "k": case "up": return move(-1);
      case "o": case "enter": if (pr) openWeb(pr); return;
      case "e": if (pr) this.doReview(pr, cx); return;
      case "t": if (pr) this.doWorktree(pr, cx); return;
      case "r": return this.refresh(cx, true);
      case "w": { const n = ACCOUNTS[(ACCOUNTS.findIndex((a) => a.id === this.acctId) + 1) % ACCOUNTS.length]; return this.setAcct(n.id, cx); }
      case "/": this.input.focus(); return;
      case "escape": if (this.filter || this.search) { this.input.set_value?.(""); this.filter = ""; this.search = null; cx.notify(); } else if (props()?.overlay) closeOverlay(props().overlay); return;
    }
  }

  // ---- pieces ----
  chip(t, text, color, id) {
    return div().id(id).flex_none().px(5).py(1).rounded(4).text_size(10.5).font_medium().text_color(color).bg(tint(color, "22")).child(text);
  }
  btn(t, id, label, onClick, { dim = false } = {}) {
    return div().id(id).flex_none().px(7).py(2).rounded(5).text_size(11).cursor_pointer()
      .text_color(dim ? t.dim : t.muted).border_1().border_color(t.border)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => onClick(cx)).child(label);
  }

  row(t, pr) {
    const k = keyOf(pr), d = derive(pr), sel = k === this.selected;
    const tone = { blocked: t.blocked, working: t.working, done: t.ansi2, idle: t.idle }[d.tone];
    const [owner, name] = pr.repository.nameWithOwner.split("/");
    const cloned = this.paths[pr.repository.nameWithOwner];
    const chips = [], others = d.awaiting.filter((x) => x !== this.acct.login);
    if (pr.state === "MERGED") chips.push(this.chip(t, "Merged", t.ansi2, `${k}-m`));
    if (pr.state === "CLOSED") chips.push(this.chip(t, "Closed", t.dim, `${k}-c`));
    if (pr.isDraft) chips.push(this.chip(t, "Draft", t.dim, `${k}-d`));
    if (d.newCommits) chips.push(this.chip(t, "New commits since your review", t.accent, `${k}-n`));
    if (pr.reviewDecision === "APPROVED") chips.push(this.chip(t, "Approved", t.ansi2, `${k}-a`));
    else if (pr.reviewDecision === "CHANGES_REQUESTED") chips.push(this.chip(t, "Changes requested", t.blocked, `${k}-r`));
    else if (pr.state === "OPEN" && !pr.isDraft && pr.reviewDecision === "REVIEW_REQUIRED") chips.push(this.chip(t, "Review required", t.muted, `${k}-q`));
    if (d.checks === "SUCCESS") chips.push(this.chip(t, "CI passing", t.ansi2, `${k}-ci`));
    else if (d.failing) chips.push(this.chip(t, "CI failing", t.blocked, `${k}-ci`));
    else if (d.checks === "PENDING" || d.checks === "EXPECTED") chips.push(this.chip(t, "CI running", t.working, `${k}-ci`));
    if (d.unresolved) chips.push(this.chip(t, `${d.unresolved} unresolved`, t.working, `${k}-u`));
    if (pr.mergeable === "CONFLICTING") chips.push(this.chip(t, "Conflicts", t.blocked, `${k}-x`));
    if (others.length && pr.viewerLatestReview == null) chips.push(this.chip(t, `waiting on ${others.slice(0, 2).join(", ")}${others.length > 2 ? "…" : ""}`, t.dim, `${k}-w`));

    return v_flex().id(`row-${k}`).px(10).py(6).gap(3).rounded(7).cursor_pointer()
      .bg(sel ? t.selected : "#00000000").hover((s) => s.bg(sel ? t.selected : t.hover))
      .on_click((_e, cx) => { this.selected = k; this.handle.focus(); cx.notify(); })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_none().size(8).rounded(4).bg(tone))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${name} #${pr.number}`))
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child(pr.title))
        .child(h_flex().flex_none().gap(4)
          .child(this.btn(t, `rv-${k}`, cloned === null ? "Clone…" : "Review", (cx) => this.doReview(pr, cx)))
          .child(this.btn(t, `op-${k}`, "Open", () => openWeb(pr), { dim: true }))
          .child(this.btn(t, `wt-${k}`, "Worktree", (cx) => this.doWorktree(pr, cx), { dim: true }))))
      .child(h_flex().gap(6).px(16).items_center().flex_wrap().text_size(11.5).text_color(t.muted)
        .child(div().child(`${pr.author?.login ?? "?"} · ${age(pr.updatedAt)}`))
        .child(div().text_color(t.ansi2).child(`+${pr.additions}`))
        .child(div().text_color(t.blocked).child(`−${pr.deletions}`))
        .child(div().text_color(t.dim).child(`${pr.changedFiles} file${pr.changedFiles === 1 ? "" : "s"}`))
        .children(chips));
  }

  section(t, id, label, prs, note) {
    const open = !this.folded.has(id);
    return v_flex().gap(2)
      .child(h_flex().id(`sec-${id}`).h(26).px(10).gap(6).items_center().cursor_pointer().text_size(11.5).font_semibold().text_color(t.dim)
        .on_click((_e, cx) => this.toggleFold(id, cx))
        .child(div().w(10).child(open ? "▾" : "▸")).child(div().child(label))
        .child(div().font_normal().child(String(prs.length))))
      .when(open && prs.length === 0, (e) => e.child(div().px(26).py(4).text_size(12).text_color(t.dim).child(note ?? "Nothing here")))
      .when(open, (e) => e.children(prs.map((p) => this.row(t, p))));
  }

  matches(pr, f) {
    return !f || `${pr.title} ${pr.repository.nameWithOwner} ${pr.author?.login} ${pr.headRefName} #${pr.number}`.toLowerCase().includes(f);
  }
  sorted(prs) { // new commits first, then recently updated
    return [...prs].sort((a, b) => (derive(b).newCommits - derive(a).newCommits) || (Date.parse(b.updatedAt) - Date.parse(a.updatedAt)));
  }

  render(cx) {
    const t = theme(), a = this.acct, d = this.data[a.id] ?? {};
    const f = this.filter.trim().toLowerCase();
    const blocks = [];
    this.flat = [];
    if (this.search) {
      const s = this.search;
      const rows = s.results ?? [];
      blocks.push(this.section(t, "search", `Search: ${s.text}`, rows, s.loading ? "Searching…" : s.error ? s.error : "No pull requests found"));
      if (!this.folded.has("search")) this.flat.push(...rows);
    } else if (d.sections) {
      for (const sec of SECTIONS) {
        const rows = this.sorted((d.sections[sec.id] ?? []).filter((p) => this.matches(p, f)));
        blocks.push(this.section(t, sec.id, sec.label, rows, f ? "No match" : undefined));
        if (!this.folded.has(sec.id)) this.flat.push(...rows);
      }
    }
    const status = d.error ? d.error : d.loading ? "Loading…" : d.at ? `Updated ${age(new Date(d.at).toISOString())} ago` : "";
    return v_flex().id("pr-hub").track_focus(this.handle).on_key_down((e, cx) => this.onKey(e, cx))
      .size_full().min_h(0).bg(t.popover).text_size(12)
      .child(h_flex().h(44).px(14).gap(10).items_center().flex_none()
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Pull requests"))
        .child(h_flex().gap(4).children(ACCOUNTS.map((x) =>
          div().id(`acct-${x.id}`).px(9).py(3).rounded(6).text_size(12).cursor_pointer()
            .text_color(x.id === a.id ? t.foreground : t.muted).bg(x.id === a.id ? t.selected : "#00000000")
            .hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.setAcct(x.id, cx)).child(x.label))))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(d.error ? t.blocked : t.dim).child(status))
        .child(this.btn(t, "refresh", "Refresh", (cx) => this.refresh(cx, true), { dim: true })))
      .child(div().px(14).pb(8).flex_none()
        .child(Input.new(this.input).h(34).px(10).rounded(8).border_1().border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().px(6).pb(10).gap(8).children(blocks))
      .child(h_flex().h(26).px(14).gap(14).items_center().flex_none().text_size(11).text_color(t.dim).border_t_1().border_color(t.border)
        .child("j/k move").child("e review").child("o open").child("t worktree").child("w account").child("/ search").child("r refresh"));
  }
}
