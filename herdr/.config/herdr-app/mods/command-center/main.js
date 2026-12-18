import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  exec, theme, appHome, readTextFile, checking, setBadge, window as hwin,
} from "herdr";

const REFRESH_MS = 5 * 60 * 1000;          // API sources every 5 min
const CAL_REFRESH_MS = 15 * 60 * 1000;     // calendar less often (osascript is heavy)
// No hosts/tokens are hard-coded here — every URL and credential comes from the
// local, git-ignored config.json in this mod's folder (see config.example.json).

// ---- data helpers -------------------------------------------------------

async function curlJson(url, args = []) {
  const r = await exec("curl", ["-sS", "--fail-with-body", "--max-time", "20",
    "-H", "Accept: application/json", ...args, url], { timeout: 25000 });
  if (r.code !== 0) throw new Error(`HTTP ${r.code}: ${(r.stderr || r.stdout).slice(0, 140)}`);
  return JSON.parse(r.stdout);
}

// Jira Cloud retired /rest/api/3/search in 2025. We use /search/jql (GET) and
// count the returned issues for an exact figure (maxResults 100; "+" if more).
async function jiraList(host, auth, q, fields = "status", max = 100) {
  const url = `${host}/rest/api/3/search/jql?jql=${encodeURIComponent(q)}`
    + `&maxResults=${max}&fields=${fields}`;
  const d = await curlJson(url, auth);
  return { issues: d.issues ?? [], more: Boolean(d.nextPageToken) };
}
const countOf = (r) => `${r.issues.length}${r.more ? "+" : ""}`;

const AGING_DAYS = 7; // in-progress ticket untouched this long = "aging"

async function fetchJira(cfg) {
  if (!cfg?.url || !cfg?.email || !cfg?.token) return { needsConfig: true };
  const host = cfg.url.replace(/\/$/, "");
  const auth = ["-u", `${cfg.email}:${cfg.token}`];
  const reviewQ = 'assignee = currentUser() AND status in ("Review","Ready for QA","Waiting for Quality Gate") ORDER BY updated DESC';
  const inProgQ = 'assignee = currentUser() AND status = "In Progress" ORDER BY updated DESC';
  const [review, inProg, open] = await Promise.all([
    jiraList(host, auth, reviewQ, "summary,status,priority,updated"),
    jiraList(host, auth, inProgQ, "summary,status,priority,updated"),
    jiraList(host, auth, "assignee = currentUser() AND statusCategory != Done"),
  ]);
  const map = (i) => ({
    key: i.key,
    summary: i.fields?.summary ?? "",
    status: i.fields?.status?.name ?? "",
    priority: i.fields?.priority?.name ?? "",
    updated: i.fields?.updated ? Date.parse(i.fields.updated) : 0,
    url: `${host}/browse/${i.key}`,
  });
  const inProgressItems = inProg.issues.map(map);
  const aging = inProgressItems
    .filter((t) => t.updated && (Date.now() - t.updated) / 86400000 >= AGING_DAYS)
    .sort((a, b) => a.updated - b.updated); // oldest first
  return {
    host,
    qa: review.issues.length,       // numeric: feeds the "Needs you" total
    inProgress: countOf(inProg),
    open: countOf(open),
    review: review.issues.map(map),
    inProgressItems,
    aging,
  };
}

async function fetchGocd(cfg) {
  if (!cfg?.host || !cfg?.user || !cfg?.token) return { needsConfig: true };
  const auth = ["-u", `${cfg.user}:${cfg.token}`];
  const d = await curlJson(`${cfg.host.replace(/\/$/, "")}/go/api/dashboard`,
    ["-H", "Accept: application/vnd.go.cd+json", ...auth]);
  const groups = d?._embedded?.pipeline_groups ?? [];
  const failing = [];
  for (const g of groups) {
    for (const p of g._embedded?.pipelines ?? []) {
      const inst = p._embedded?.instances?.[0];
      const stages = inst?._embedded?.stages ?? [];
      if (stages.some((s) => s.status === "Failed" || s.status === "Failing")) {
        failing.push(p.name);
      }
    }
  }
  return { failing: failing.length, names: failing.slice(0, 8) };
}

async function fetchSlack(cfg) {
  if (!cfg?.token) return { needsConfig: true };
  const q = cfg.query || "is:unread";
  const d = await curlJson(
    `https://slack.com/api/search.messages?query=${encodeURIComponent(q)}&count=1`,
    ["-H", `Authorization: Bearer ${cfg.token}`]);
  if (!d.ok) throw new Error(d.error || "slack error");
  return { mentions: d.messages?.total ?? 0 };
}

// Calls a stateless MCP-over-HTTP server's tool (the time-tracking app, whose
// URL + token come from config.json) and returns the tool's JSON result, parsed.
async function mcpTool(url, token, name, args = {}) {
  const r = await exec("curl", ["-sS", "--max-time", "20", url,
    "-H", `Authorization: Bearer ${token}`,
    "-H", "Accept: application/json, text/event-stream",
    "-H", "Content-Type: application/json",
    "--data", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  ], { timeout: 25000 });
  if (r.code !== 0) throw new Error(`HTTP ${r.code}: ${(r.stderr || r.stdout).slice(0, 120)}`);
  const env = JSON.parse(r.stdout);
  if (env.error) throw new Error(env.error.message || "mcp error");
  const text = env.result?.content?.[0]?.text;
  return text ? JSON.parse(text) : env.result;
}

function todayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function fetchTime(cfg) {
  if (!cfg?.url || !cfg?.token) return { needsConfig: true };
  const day = todayLocal();
  const [summary, timer] = await Promise.all([
    mcpTool(cfg.url, cfg.token, "time_summary", { start_date: day, end_date: day }),
    mcpTool(cfg.url, cfg.token, "get_running_timer", {}),
  ]);
  const r = timer?.running ? (timer.entry || timer) : null;
  return {
    today: summary?.total_label ?? "0m",
    topProject: summary?.projects?.[0]?.project ?? null,
    running: r ? {
      what: r.description || r.task || r.task_title || "timer running",
      project: r.project || r.project_name || "",
      startedAt: r.start_time || r.started_at || null,
    } : null,
    web: cfg.url.replace(/\/api\/mcp.*$/, ""),
  };
}

async function fetchCalendar() {
  // macOS Calendar.app via AppleScript. Needs Automation permission for Herdr.
  const script = `
    set out to ""
    set now to current date
    set midnight to now - (time of now)
    set endOfDay to midnight + (2 * 24 * 60 * 60)
    tell application "Calendar"
      repeat with c in calendars
        repeat with e in (every event of c whose start date is greater than or equal to now and start date is less than endOfDay)
          set out to out & (start date of e as string) & "\\t" & (summary of e) & "\\n"
        end repeat
      end repeat
    end tell
    return out`;
  const r = await exec("osascript", ["-e", script], { timeout: 25000 });
  if (r.code !== 0) throw new Error((r.stderr || "calendar").slice(0, 120));
  const events = r.stdout.split("\n").filter(Boolean).map((line) => {
    const [when, ...rest] = line.split("\t");
    return { when: new Date(when), label: rest.join("\t") };
  }).filter((e) => !isNaN(e.when)).sort((a, b) => a.when - b.when);
  return { items: events.slice(0, 8) };
}

function fmtTime(d) {
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function ago(ms) {
  if (!ms) return "never";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  return `${Math.round(m / 60)}h ago`;
}

// ---- view ---------------------------------------------------------------

export default class CommandCenter extends View {
  init(_props, cx) {
    this.data = { loading: true };
    this.cal = { loading: true };
    this.at = null;
    if (checking()) return;
    this.refresh(cx);
    this.refreshCal(cx);
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
    cx.timer.every(CAL_REFRESH_MS, (cx) => this.refreshCal(cx));
  }

  async secrets() {
    const raw = await readTextFile(`${appHome()}/mods/command-center/config.json`).catch(() => null);
    try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
  }

  refresh(cx) {
    cx.spawn(async (cx) => {
      if (hwin()?.visible === false) return;
      const s = await this.secrets();
      const [jira, gocd, slack, time] = await Promise.all([
        fetchJira(s.jira).catch((e) => ({ error: String(e.message || e) })),
        fetchGocd(s.gocd).catch((e) => ({ error: String(e.message || e) })),
        fetchSlack(s.slack).catch((e) => ({ error: String(e.message || e) })),
        fetchTime(s.timetracking).catch((e) => ({ error: String(e.message || e) })),
      ]);
      this.data = { loading: false, jira, gocd, slack, time };
      this.at = Date.now();
      const needs = (jira?.qa ?? 0) + (slack?.mentions ?? 0);
      setBadge(needs > 0 ? String(needs) : null);
      cx.notify();
    });
  }

  refreshCal(cx) {
    cx.spawn(async (cx) => {
      if (hwin()?.visible === false) return;
      this.cal = await fetchCalendar().catch((e) => ({ error: String(e.message || e) }));
      cx.notify();
    });
  }

  open(url) {
    exec("open", [url]).catch(() => {});
  }

  // A KPI tile like the screenshot.
  tile(t, { label, value, sub, accent, dot, onClick, id }) {
    let card = v_flex().gap(10).p(16).rounded(12).bg(t.surface)
      .border(1).border_color(t.border).flex_1().min_w(170)
      .child(div().text_size(12.5).text_color(t.muted).child(label))
      .child(h_flex().items_center().gap(8)
        .when(Boolean(dot), (el) => el.child(div().size(9).rounded(5).bg(accent || t.accent)))
        .child(div().text_size(34).font_bold().text_color(t.foreground).child(String(value))))
      .child(div().text_size(12).text_color(t.dim).child(sub || ""));
    if (onClick) {
      card = card.id(id).hover((s) => s.border_color(t.accent)).on_click(() => onClick());
    }
    return card;
  }

  render(cx) {
    const t = theme();
    const d = this.data;
    const j = d.jira || {};
    const g = d.gocd || {};
    const sl = d.slack || {};
    const tt = d.time || {};
    const elapsed = (iso) => {
      const ms = Date.now() - Date.parse(iso);
      if (!iso || isNaN(ms) || ms < 0) return "";
      const m = Math.floor(ms / 60000);
      return m < 60 ? ` · ${m}m` : ` · ${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
    };
    const ttSub = tt.needsConfig ? "add time-tracking"
      : tt.error ? "error"
      : tt.running ? `▶ ${tt.running.what}${elapsed(tt.running.startedAt)}`
      : (tt.topProject || "no timer running");

    const needsYou = (j.qa ?? 0) + (sl.mentions ?? 0);
    const needsSub = [
      sl.needsConfig ? null : `${sl.mentions ?? 0} Slack`,
      j.needsConfig ? null : `${j.qa ?? 0} QA`,
    ].filter(Boolean).join(" · ") || "connect sources";

    // Section title
    const H = (text) => div().text_size(12).font_semibold().text_color(t.muted).child(text.toUpperCase());

    const header = h_flex().items_center().gap(14).mb(4)
      .child(div().text_size(20).font_bold().text_color(t.foreground).child("HQ"))
      .child(div().flex_1())
      .child(div().text_size(12).text_color(t.dim)
        .child(d.loading ? "loading…" : `updated ${ago(this.at)}`))
      .child(div().id("refresh").text_size(12).text_color(t.accent)
        .hover((s) => s.text_color(t.foreground))
        .on_click(() => this.refresh(cx)).child("↻ refresh"));

    const tiles = h_flex().gap(12).children([
      this.tile(t, {
        id: "t-needs", label: "Needs you", value: needsYou, sub: needsSub,
        accent: t.blocked, dot: true, onClick: () => j.host && this.open(`${j.host}/jira/your-work`),
      }),
      this.tile(t, {
        id: "t-jira", label: "Your move in Jira",
        value: j.needsConfig ? "–" : (j.inProgress ?? 0),
        sub: j.needsConfig ? "add Jira token" : (j.error ? "error" : `${j.open ?? 0} open tickets`),
        accent: t.accent, onClick: () => j.host && this.open(`${j.host}/jira/your-work`),
      }),
      this.tile(t, {
        id: "t-ci", label: "Pipelines",
        value: g.needsConfig ? "–" : (g.failing ?? 0),
        sub: g.needsConfig ? "add GoCD creds" : (g.error ? "error" : (g.failing ? `${g.failing} failing` : "all green")),
        accent: (g.failing ?? 0) > 0 ? t.blocked : t.done, dot: true,
      }),
      this.tile(t, {
        id: "t-time", label: "Tracked today",
        value: tt.needsConfig ? "–" : (tt.today ?? "0m"),
        sub: ttSub, accent: tt.running ? t.working : t.accent, dot: Boolean(tt.running),
        onClick: () => tt.web && this.open(tt.web),
      }),
    ]);

    // Calendar card
    const cal = this.cal || {};
    const calCard = v_flex().gap(8).p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
      .child(H("Next up"))
      .child(
        cal.loading ? div().text_size(12.5).text_color(t.dim).child("loading calendar…")
        : cal.error ? div().text_size(12.5).text_color(t.dim).child(`calendar unavailable — grant Herdr access to Calendar`)
        : (cal.items?.length ?? 0) === 0 ? div().text_size(12.5).text_color(t.dim).child("nothing on the calendar")
        : v_flex().gap(6).children(cal.items.map((e, i) =>
            h_flex().gap(10).items_center()
              .child(div().w(52).text_size(12).text_color(t.accent).child(fmtTime(e.when)))
              .child(div().flex_1().truncate().text_size(13).text_color(t.foreground).child(e.label))))
      );

    // ---- DevOps dashboard: In Progress / Review-QA / Aging ----
    const prColor = (p) => (p === "Highest" || p === "High") ? t.blocked : p === "Medium" ? t.working : t.dim;
    const ageDays = (ms) => ms ? Math.floor((Date.now() - ms) / 86400000) : 0;

    const row = (it, trailing) =>
      h_flex().id(`it-${it.key}`).gap(10).items_center().py(4).px(6).rounded(6)
        .hover((s) => s.bg(t.raised)).on_click(() => this.open(it.url))
        .child(div().size(7).rounded(4).bg(prColor(it.priority)))
        .child(div().w(104).text_size(12.5).font_semibold().text_color(t.accent).child(it.key))
        .child(div().flex_1().truncate().text_size(13).text_color(t.foreground).child(it.summary))
        .when(Boolean(trailing), (el) => el.child(trailing));

    const section = (mark, title, list, empty, rowFn) =>
      v_flex().gap(8).p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
        .child(h_flex().items_center()
          .child(H(`${mark} ${title}`)).child(div().flex_1())
          .child(div().text_size(12).text_color(t.dim).child(String(list.length))))
        .child(list.length === 0
          ? div().text_size(12.5).text_color(t.dim).child(empty)
          : v_flex().gap(2).children(list.map(rowFn)));

    const dashboard =
      j.needsConfig
        ? v_flex().p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
            .child(div().text_size(12.5).text_color(t.dim).child("add a Jira API token in secrets.json to populate"))
        : j.error
        ? v_flex().p(16).rounded(12).bg(t.surface).border(1).border_color(t.border)
            .child(div().text_size(12.5).text_color(t.blocked).child(`Jira error: ${j.error}`))
        : v_flex().gap(12).children([
            section("◆", "In Progress", j.inProgressItems ?? [], "nothing in progress 🎉",
              (it) => row(it, div().text_size(11.5).text_color(prColor(it.priority)).child(it.priority))),
            section("⟳", "Review / QA", j.review ?? [], "nothing awaiting review",
              (it) => row(it, div().text_size(11.5).text_color(t.working).child(it.status))),
            section("⚠", "Aging", j.aging ?? [], `all fresh — nothing in progress ≥ ${AGING_DAYS}d`,
              (it) => {
                const dnum = ageDays(it.updated);
                return row(it, div().text_size(11.5).font_semibold()
                  .text_color(dnum >= 30 ? t.blocked : t.working).child(`${dnum}d`));
              }),
          ]);

    return v_flex().id("root").size_full().bg(t.canvas).p(18).gap(14).overflow_y_scroll()
      .on_size_change((size, cx) => { this.size = size; cx.notify(); })
      .child(header)
      .child(tiles)
      .child(h_flex().gap(12).items_start()
        .child(div().flex_1().child(dashboard))
        .child(div().w(300).child(calCard)));
  }
}
