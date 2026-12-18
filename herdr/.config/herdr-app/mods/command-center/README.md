# command-center (Herdr mod)

The **HQ** dashboard tab for Herdr: KPI tiles (Needs you · Your move in Jira ·
Pipelines · Tracked today), a Next-up calendar, and a DevOps ticket board
(In Progress / Review-QA / Aging). Open it from the command palette (⌘⇧P →
"Command Center (HQ)").

## Configuration — no secrets in git

This folder holds only **code**. Every URL and credential lives in a local
`config.json` that is **git-ignored and never stowed**. It is generated from
the `HQ_*` variables in `~/dotfiles/config` (your git-ignored root config;
see `config.example` for the keys):

```sh
~/dotfiles/setup/herdr.sh      # renders config.json from ~/dotfiles/config
```

`config.example.json` shows the shape. A source with blank/missing values
simply shows an "add …" state in the tab, so you can wire them in one at a
time (Jira, GoCD, Slack, time-tracking).

Data is fetched with `curl` from the mod itself (Jira Cloud REST, GoCD
dashboard API, Slack search, the time-tracking app's stateless MCP-over-HTTP
endpoint) and the macOS Calendar via `osascript`.
