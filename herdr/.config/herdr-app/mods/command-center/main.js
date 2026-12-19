// HQ: the Optimy command center. This mod never fetches — bin/hq-sync writes
// data/*.json (atomically, with a status.json) and the mod reads those files and
// watches the folder. The visible pane drives the sync on a timer. See bin/hq-sync
// and README.md. Tokens/URLs live only in the git-ignored config.json.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  exec, run, theme, home, appHome, readTextFile, checking, setBadge, window as hwin,
} from "herdr";

const SYNC_MS = 15 * 60 * 1000; // drive the sync this often while visible
const FRESH_S = 15 * 60 - 20;   // but only refresh sources older than this (seconds)
const AGING_DAYS = 7;           // an In-Progress ticket untouched this long is "aging"
const DATA_FILES = ["jira", "time", "tasks", "calendar", "gocd", "slack", "sessions", "status"];

// ---- Jira workflow stages (Optimy) --------------------------------------
// Where a ticket sits, and whether the next move is mine.
const STAGES = {
  "To Do": "todo", "Hold": "todo", "Waiting for CS": "waiting",
  "In Progress": "doing", "Blocked": "blocked",
  "Review": "review", "Feedback Code Review": "review", "Fixing Code Review": "review",
  "Waiting for Quality Gate": "qa", "Ready for QA": "qa", "Feedback QA": "qa",
  "Done": "done", "Released": "done", "Accepted": "done", "Closed": "done",
};
const MY_MOVE = new Set(["Feedback Code Review", "Fixing Code Review", "Feedback QA"]);
const STAGE_ORDER = ["blocked", "doing", "review", "qa", "waiting", "todo"];
const STAGE_LABEL = { blocked: "Blocked", doing: "In progress", review: "Code review", qa: "QA", waiting: "Waiting", todo: "To do", done: "Done" };
function stageOf(i) {
  if (!i) return "todo";
  return STAGES[i.status] ?? (i.category === "done" ? "done" : i.category === "new" ? "todo" : "doing");
}
function stageColor(t, s, status) {
  if (status && MY_MOVE.has(status)) return t.blocked;
  return { todo: t.dim, doing: t.working, review: t.accent, qa: t.working, waiting: t.dim, blocked: t.blocked, done: t.done }[s] ?? t.dim;
}

// ---- small helpers ------------------------------------------------------
function ago(ms) {
  if (!ms) return "";
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
const agoText = (ms) => { const a = ago(ms); return a === "now" ? "just now" : a ? `${a} ago` : ""; };
function fmtClock(iso) {
  const d = new Date(iso);
  return isNaN(d) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// ---- view ---------------------------------------------------------------

export default class CommandCenter extends View {
  init(_props, cx) {
    this.d = {};
    this.sig = "";
    this.loadedAt = 0;
    this.at = null;
    try { this.folded = new Set(JSON.parse(localStorage.getItem("hq.folded") || "[]")); }
    catch { this.folded = new Set(); }
    if (checking()) return;
    this.reload(cx);
    this.sync(cx, false);
    // The mod drives the sync and reloads once it finishes (see sync()), so there is no
    // folder watch to storm on hq-sync's own writes. A slow reload still picks up a run
    // started elsewhere (a terminal), and repaints only if the data actually changed.
    cx.timer.every(SYNC_MS, (cx) => { if (hwin()?.visible !== false) this.sync(cx, false); });
    cx.timer.every(30000, (cx) => this.reload(cx));
  }

  // Outside the mod folder on purpose — see bin/hq-sync. Writes under mods/<name>/
  // trigger Herdr's hot reload, which re-mounts the panel (scroll jumps to top).
  dataDir() { return `${home()}/.cache/herdr-command-center`; }
  binPath() { return `${appHome()}/mods/command-center/bin/hq-sync`; }

  reload(cx) {
    cx.spawn(async (cx) => {
      const next = {};
      for (const f of DATA_FILES) {
        try {
          const text = await readTextFile(`${this.dataDir()}/${f}.json`);
          next[f] = text ? JSON.parse(text) : (this.d[f] ?? null);
        } catch { next[f] = this.d[f] ?? null; }
      }
      // Repaint only when the content that the UI shows changed. Fold the volatile
      // status timestamps down to per-source errors so a plain re-sync (same data,
      // new ok_at/seconds) does not trigger a render.
      const stable = { ...next };
      if (stable.status) stable.status = Object.fromEntries(
        Object.entries(stable.status).map(([k, v]) => [k, v?.error ?? null]));
      const sig = JSON.stringify(stable);
      this.d = next;
      this.loadedAt = this.loadedAt || Date.now();
      this.at = this.freshestSync();
      if (sig === this.sig) return;   // nothing the panel shows has changed: no repaint
      this.sig = sig;
      this.loadedAt = Date.now();
      setBadge(this.needsYou() > 0 ? String(this.needsYou()) : null);
      cx.notify();
    });
  }

  sync(cx, force) {
    if (this.syncing) return;
    this.syncing = true;
    cx.notify();   // show "syncing…" right away (uses the caller's live cx)
    cx.spawn(async (cx) => {
      try {
        const args = force ? ["all"] : ["all", "--if-older", String(FRESH_S)];
        await exec(this.binPath(), args, { timeout: 600000 }).catch(() => null);
      } finally {
        this.syncing = false;
        this.reload(cx);   // repaints if the data changed
        cx.notify();       // always clear the "syncing…" state
      }
    });
  }

  // freshest ok_at across sources, as a timestamp
  freshestSync() {
    const st = this.d.status ?? {};
    let best = 0;
    for (const k of Object.keys(st)) { const ms = Date.parse(st[k]?.ok_at ?? ""); if (ms > best) best = ms; }
    return best || null;
  }

  issues() { return this.d.jira?.issues ?? []; }
  watching() { return this.d.jira?.watching ?? []; }
  site() { return this.d.jira?.site ?? ""; }
  myMove() { return this.issues().filter((i) => MY_MOVE.has(i.status)); }
  needsYou() { return this.myMove().length + (this.d.slack?.mentions ?? 0); }
  sessions() { return this.d.sessions?.sessions ?? []; }
  open(url) { if (url) exec("open", [url]).catch(() => {}); }

  // Fold/unfold a panel by key; persists so it survives reloads.
  toggleFold(key, cx) {
    if (!this.folded) this.folded = new Set();
    this.folded.has(key) ? this.folded.delete(key) : this.folded.add(key);
    try { localStorage.setItem("hq.folded", JSON.stringify([...this.folded])); } catch { /* ignore */ }
    cx.notify();
  }

  // Resume a Claude Code session in a new Herdr tab, in the folder it ran in.
  resume(s) {
    run("tab.new", { folder: s.cwd || home(), name: (s.title || s.id).slice(0, 40),
      focus: true, argv: ["claude", "--resume", s.id] });
  }

  // Delete a session transcript. Two-click: first arms, second removes.
  delSession(s, cx) {
    if (this.pendDel !== s.id) { this.pendDel = s.id; cx.notify(); return; }
    this.pendDel = null;
    cx.spawn(async (cx) => {
      await exec("rm", ["-f", s.file]).catch(() => null);
      this.sync(cx, true);   // re-scan so the row disappears
    });
  }

  // A KPI tile.
  tile(t, { label, value, sub, accent, dot, onClick, id }) {
    let card = v_flex().gap(10).p(16).rounded(12).bg(t.surface)
      .border(1).border_color(t.border).flex_1().min_w(170)
      .child(div().text_size(12.5).text_color(t.muted).child(label))
      .child(h_flex().items_center().gap(8)
        .when(Boolean(dot), (el) => el.child(div().size(9).rounded(5).bg(accent || t.accent)))
        .child(div().text_size(34).font_bold().text_color(t.foreground).child(String(value))))
      .child(div().text_size(12).text_color(t.dim).child(sub || ""));
    if (onClick) card = card.id(id).hover((s) => s.border_color(t.accent)).on_click(() => onClick());
    return card;
  }

  render(cx) {
    const t = theme();
    const site = this.site();
    const jerr = this.d.status?.jira?.error;
    const issues = this.issues();
    const H = (text) => div().text_size(12).font_semibold().text_color(t.muted).child(text.toUpperCase());

    // ---- header
    const header = h_flex().items_center().gap(14).mb(4)
      .child(div().text_size(20).font_bold().text_color(t.foreground).child("HQ"))
      .child(div().flex_1())
      .child(div().text_size(12).text_color(t.dim)
        .child(this.syncing ? "syncing…" : this.at ? `updated ${agoText(this.at)}` : "loading…"))
      .child(div().id("refresh").text_size(12).text_color(this.syncing ? t.dim : t.accent)
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.sync(cx, true)).child("↻ sync"));

    // ---- tiles
    const g = this.d.gocd || {};
    const tt = this.d.time || {};
    const sl = this.d.slack || {};
    const myMove = this.myMove();
    const elapsed = (iso) => {
      const ms = Date.now() - Date.parse(iso);
      if (!iso || isNaN(ms) || ms < 0) return "";
      const m = Math.floor(ms / 60000);
      return m < 60 ? ` · ${m}m` : ` · ${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
    };
    const ttSub = this.d.status?.time?.error ? "error"
      : tt.running ? `▶ ${tt.running.what}${elapsed(tt.running.startedAt)}`
      : (tt.topProject || "no timer running");
    const needsSub = [sl.mentions != null ? `${sl.mentions} Slack` : null, `${myMove.length} to action`].filter(Boolean).join(" · ");

    const tiles = h_flex().gap(12).children([
      this.tile(t, { id: "t-needs", label: "Needs you", value: this.needsYou(), sub: needsSub,
        accent: this.needsYou() ? t.blocked : t.done, dot: true, onClick: () => this.open(`${site}/jira/your-work`) }),
      this.tile(t, { id: "t-jira", label: "Your move in Jira", value: myMove.length,
        sub: jerr ? "jira error" : `${issues.length} open tickets`, accent: t.accent,
        onClick: () => this.open(`${site}/jira/your-work`) }),
      this.tile(t, { id: "t-ci", label: "Pipelines",
        value: this.d.status?.gocd?.error ? "–" : (g.failing ?? 0),
        sub: this.d.status?.gocd?.error ? "add GoCD creds" : (g.failing ? `${g.failing} failing` : "all green"),
        accent: (g.failing ?? 0) > 0 ? t.blocked : t.done, dot: true }),
      this.tile(t, { id: "t-time", label: "Tracked today",
        value: this.d.status?.time?.error ? "–" : (tt.today ?? "0m"),
        sub: ttSub, accent: tt.running ? t.working : t.accent, dot: Boolean(tt.running),
        onClick: () => this.open(tt.web) }),
    ]);

    // ---- board: my tickets grouped by stage, my-move first inside each stage
    const byStage = new Map(STAGE_ORDER.map((s) => [s, []]));
    for (const i of issues) byStage.get(stageOf(i))?.push(i);
    for (const list of byStage.values())
      list.sort((a, b) => Number(MY_MOVE.has(b.status)) - Number(MY_MOVE.has(a.status)) || Date.parse(b.updated || 0) - Date.parse(a.updated || 0));

    const row = (i) => {
      const upd = Date.parse(i.updated || 0);
      const aging = stageOf(i) === "doing" && upd && (Date.now() - upd) / 86400000 >= AGING_DAYS;
      const mine = MY_MOVE.has(i.status);
      return h_flex().id(`it-${i.key}`).gap(10).items_center().py(4).px(6).rounded(6)
        .hover((s) => s.bg(t.raised)).on_click(() => this.open(`${site}/browse/${i.key}`))
        .child(div().size(7).rounded(4).bg(mine ? t.blocked : stageColor(t, stageOf(i), i.status)))
        .child(div().w(104).text_size(12.5).font_semibold().text_color(t.accent).child(i.key))
        .child(div().flex_1().truncate().text_size(13).text_color(t.foreground).child(i.summary ?? ""))
        .when(aging, (el) => el.child(div().text_size(11).font_semibold().text_color(t.blocked).child(`${Math.floor((Date.now() - upd) / 86400000)}d`)))
        .when(mine, (el) => el.child(div().text_size(11).font_semibold().text_color(t.blocked).child(i.status)))
        .when(!mine, (el) => el.child(div().text_size(11).text_color(t.dim).child(ago(upd))));
    };

    // A panel with a clickable header (chevron) that folds/unfolds its body.
    const card = (key, dot, title, right, body) => {
      const open = !(this.folded && this.folded.has(key));
      return v_flex().gap(8).p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().id(`hd-${key}`).items_center().on_click((_e, cx) => this.toggleFold(key, cx)).hover((s) => s.opacity(0.9))
          .child(div().w(14).flex_none().text_size(10).text_color(t.dim).child(open ? "▾" : "▸"))
          .when(Boolean(dot), (el) => el.child(div().size(8).rounded(4).bg(dot).mr(8)))
          .child(H(title)).child(div().flex_1())
          .when(right != null, (el) => el.child(right)))
        .when(open, (el) => el.child(body));
    };

    const section = (s) => {
      const list = byStage.get(s);
      return card(`stage:${s}`, stageColor(t, s), STAGE_LABEL[s],
        div().text_size(12).text_color(t.dim).child(String(list.length)),
        v_flex().gap(2).children(list.map(row)));
    };

    const board = jerr
      ? v_flex().p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
          .child(div().text_size(12.5).text_color(t.blocked).child(`Jira error: ${jerr}`))
      : issues.length === 0
      ? v_flex().p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
          .child(div().text_size(12.5).text_color(t.dim).child(this.loadedAt ? "no open tickets 🎉" : "loading…"))
      : v_flex().gap(12).children(STAGE_ORDER.filter((s) => byStage.get(s).length).map(section));

    // ---- linked: my tickets that link to another issue, with the linked issue's live status
    const linked = issues.filter((i) => (i.links?.length ?? 0) > 0);
    const linkRow = (i) =>
      v_flex().id(`lk-${i.key}`).gap(5).py(6).px(6).rounded(6).hover((s) => s.bg(t.raised))
        .child(h_flex().gap(10).items_center()
          .child(div().size(7).rounded(4).bg(stageColor(t, stageOf(i), i.status)))
          .child(div().w(104).text_size(12.5).font_semibold().text_color(t.accent)
            .hover((s) => s.text_color(t.foreground)).on_click(() => this.open(`${site}/browse/${i.key}`)).child(i.key))
          .child(div().flex_1().truncate().text_size(13).text_color(t.foreground).child(i.summary ?? ""))
          .child(div().text_size(11).text_color(t.dim).child(i.status ?? "")))
        .child(v_flex().gap(3).pl(26).children(i.links.map((l) =>
          h_flex().gap(8).items_center()
            .child(div().w(90).flex_none().truncate().text_size(11).text_color(t.dim).child(l.rel ?? "linked"))
            .child(div().w(100).flex_none().text_size(12).font_semibold().text_color(t.accent)
              .hover((s) => s.text_color(t.foreground)).on_click(() => this.open(`${site}/browse/${l.key}`)).child(l.key))
            .child(h_flex().w(118).flex_none().gap(5).items_center()
              .child(div().size(7).rounded(4).flex_none().bg(stageColor(t, stageOf(l), l.status)))
              .child(div().truncate().text_size(11).font_semibold().text_color(stageColor(t, stageOf(l), l.status)).child(l.status ?? "?")))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(l.summary ?? "")))));
    const linkedCard = jerr || linked.length === 0 ? null
      : card("linked", t.working, "Linked",
          div().text_size(12).text_color(t.dim).child(String(linked.length)),
          v_flex().gap(2).children(linked.map(linkRow)));

    // ---- watching: every ticket I watch, most-recently-updated first
    const watching = this.watching().slice().sort((a, b) => Date.parse(b.updated || 0) - Date.parse(a.updated || 0));
    const watchRow = (i) =>
      h_flex().id(`w-${i.key}`).gap(10).items_center().py(4).px(6).rounded(6)
        .hover((s) => s.bg(t.raised)).on_click(() => this.open(`${site}/browse/${i.key}`))
        .child(div().size(7).rounded(4).bg(stageColor(t, stageOf(i), i.status)))
        .child(div().w(104).text_size(12.5).font_semibold().text_color(t.accent).child(i.key))
        .child(div().flex_1().truncate().text_size(13).text_color(t.foreground).child(i.summary ?? ""))
        .child(div().w(120).truncate().text_size(11).text_color(t.dim).child(i.status ?? ""))
        .child(div().w(44).text_size(11).text_color(t.dim).child(ago(Date.parse(i.updated || 0))));
    const watchingCard = jerr ? null : card("watching", t.accent, "Watching",
      div().text_size(12).text_color(t.dim).child(`${watching.length}${this.d.jira?.watchingMore ? "+" : ""}`),
      watching.length === 0
        ? div().text_size(12.5).text_color(t.dim).child(this.loadedAt ? "not watching anything" : "loading…")
        : v_flex().gap(2).children(watching.map(watchRow)));

    // ---- calendar card
    const cal = this.d.calendar || {};
    const calErr = this.d.status?.cal?.error;
    const events = (cal.events ?? []).filter((e) => {
      const end = Date.parse(e.end || e.start); return !isNaN(end) && end >= Date.now() - 3600000;
    }).slice(0, 8);
    const calCard = card("calendar", null, "Next up", null,
      cal.source === "off" || (!cal.source && !cal.events) ? div().text_size(12.5).text_color(t.dim).child("calendar off — see README")
      : calErr ? div().text_size(12.5).text_color(t.dim).child("calendar unavailable")
      : events.length === 0 ? div().text_size(12.5).text_color(t.dim).child("nothing on the calendar")
      : v_flex().gap(6).children(events.map((e) =>
          h_flex().gap(10).items_center()
            .child(div().w(52).text_size(12).text_color(t.accent).child(e.all_day ? "all day" : fmtClock(e.start)))
            .child(div().flex_1().truncate().text_size(13).text_color(t.foreground).child(e.summary)))));

    // ---- tasks card (time-tracking Work board)
    const tk = this.d.tasks || {};
    const tkErr = this.d.status?.time?.error;
    const taskGroup = (title, mark, items, color) =>
      v_flex().gap(4)
        .child(h_flex().items_center()
          .child(div().text_size(11).font_semibold().text_color(t.muted).child(`${mark} ${title.toUpperCase()}`))
          .child(div().flex_1())
          .child(div().text_size(11).text_color(t.dim).child(String(items.length))))
        .child(items.length === 0
          ? div().text_size(12).text_color(t.dim).child("—")
          : v_flex().gap(3).children(items.slice(0, 8).map((title) =>
              h_flex().gap(8).items_center()
                .child(div().size(6).rounded(3).bg(color))
                .child(div().flex_1().truncate().text_size(12.5).text_color(t.foreground).child(title)))));
    const tasksRight = div().id("tasks-open").text_size(11).text_color(t.accent)
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); this.open(tk.web); }).child("open ↗");
    const tasksCard = card("tasks", null, "Tasks", tasksRight,
      tkErr ? div().text_size(12.5).text_color(t.dim).child("tasks unavailable")
      : v_flex().gap(12)
          .child(taskGroup("In Progress", "▶", tk.inProgress ?? [], t.working))
          .child(taskGroup("Todo", "○", tk.todo ?? [], t.accent)));

    // ---- sessions card (Claude Code sessions, recent first — click to resume, ✕ to delete)
    const sess = this.sessions();
    const sessRow = (s) => {
      const armed = this.pendDel === s.id;
      return h_flex().id(`se-${s.id}`).gap(8).items_center().py(5).px(6).rounded(6).hover((x) => x.bg(t.raised))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .hover((x) => x.opacity(0.85)).on_click(() => this.resume(s))
          .child(div().truncate().text_size(12.5).text_color(t.foreground).child(s.title || s.id.slice(0, 8)))
          .child(div().truncate().text_size(10.5).text_color(t.dim).child(`${s.project || "~"} · ${ago(s.updated)}`)))
        .child(div().id(`se-del-${s.id}`).flex_none().text_size(armed ? 11 : 13).px(4).font_semibold()
          .text_color(armed ? t.blocked : t.dim).hover((x) => x.text_color(t.blocked))
          .on_click((_e, cx) => this.delSession(s, cx)).child(armed ? "delete?" : "✕"));
    };
    const sessErr = this.d.status?.sessions?.error;
    const sessionsCard = card("sessions", null, "Sessions",
      div().text_size(12).text_color(t.dim).child(String(sess.length)),
      sessErr ? div().text_size(12.5).text_color(t.dim).child("sessions unavailable")
      : sess.length === 0 ? div().text_size(12.5).text_color(t.dim).child(this.loadedAt ? "no recent sessions" : "loading…")
      : v_flex().gap(2).children(sess.map(sessRow)));

    return v_flex().id("root").size_full().bg(t.canvas).p(18).gap(14).overflow_y_scroll()
      .child(header)
      .child(tiles)
      .child(h_flex().gap(12).items_start()
        .child(v_flex().flex_1().min_w(0).gap(14).child(board)
          .when(Boolean(linkedCard), (el) => el.child(linkedCard))
          .when(Boolean(watchingCard), (el) => el.child(watchingCard)))
        .child(v_flex().w(300).flex_none().gap(14).child(sessionsCard).child(calCard).child(tasksCard)));
  }
}
