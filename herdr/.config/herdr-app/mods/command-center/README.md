# command-center (Herdr mod)

The **HQ** dashboard tab for Herdr: KPI tiles (Needs you · Your move in Jira ·
Pipelines · Tracked today), a **stage board** of your Jira tickets (Blocked /
In progress / Code review / QA / Waiting / To do, with the ones that need your
move highlighted), a Next-up calendar, and your time-tracking task list. Open it
from the command palette (⌘⇧P → "Command Center (HQ)").

## Architecture: sync engine + reader

The mod itself never fetches. A small sync engine, **`bin/hq-sync`** (Python),
pulls every source and writes snapshots to **`~/.cache/herdr-command-center/*.json`**
atomically, with a `status.json` recording each source's last ok/error. The mod
reads those files and the visible pane drives `hq-sync` on a timer (every 15 min,
`all --if-older`). This keeps the UI non-blocking and keeps the last good data
when a source fails.

The data dir lives **outside** the mod folder on purpose: Herdr hot-reloads (and
re-mounts, resetting scroll) a mod whenever any file under `mods/<name>/` changes,
so writing snapshots there would make the panel flicker on every sync.

```sh
bin/hq-sync all      # refresh every source
bin/hq-sync jira     # just one
bin/hq-sync status   # print data/status.json
```

The cache dir is created at runtime; nothing under it is in git.

## Configuration — no secrets in git

This folder holds only **code**. Every URL and credential lives in a local
`config.json` that is **git-ignored and never stowed**, generated from the
`HQ_*` variables in `~/dotfiles/config` (see `config.example` for the keys):

```sh
~/dotfiles/setup/herdr.sh      # renders config.json from ~/dotfiles/config
```

`config.example.json` shows the shape. A source with blank/missing values just
shows an "add …" / error state in the tab, so you can wire them in one at a time
(Jira, GoCD, Slack, time-tracking).

Sources fetched with `curl`: Jira Cloud REST (`/search/jql`), GoCD dashboard
API, Slack search, and the time-tracking app's stateless MCP-over-HTTP endpoint
(today's time, running timer, and the Work board's task list).

## Calendar

`calendar.source` in `config.json` picks how the calendar is read:

- **`off`** (default) — no calendar. Nothing is fetched.
- **`connector`** — a headless `claude -p --model haiku` run makes the Google
  Calendar MCP call, the tool *result* is parsed from the stream (never the
  model's words), and the run's session files are deleted after. Needs a Google
  Calendar connector enabled in your `claude` (`claude mcp ...` or claude.ai →
  Connectors). ~$0.07 and a few seconds per refresh.
- **`macos`** — macOS Calendar.app via `osascript`. Needs Herdr's Automation
  permission for Calendar (System Settings → Privacy & Security → Automation).
- **`auto`** — try the connector, fall back to macOS Calendar.

Set it via `HQ_CAL_SOURCE` (and `HQ_CAL_DAYS`) in `~/dotfiles/config`, then
rerun `setup/herdr.sh`.
