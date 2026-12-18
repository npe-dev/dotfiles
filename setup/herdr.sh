#!/usr/bin/env bash
#
# Render the Herdr command-center mod's local config.json from ~/dotfiles/config.
# The config.json holds all URLs + tokens for the HQ dashboard and is
# git-ignored / never stowed — this script is the only thing that writes it.
#
set -euo pipefail

ROOT_CONFIG="$HOME/dotfiles/config"
DEST="$HOME/.config/herdr-app/mods/command-center/config.json"

# shellcheck disable=SC1090
[ -f "$ROOT_CONFIG" ] && source "$ROOT_CONFIG"

if ! command -v jq >/dev/null 2>&1; then
    echo "herdr.sh: jq is required to render config.json" >&2
    exit 1
fi

mkdir -p "$(dirname "$DEST")"
jq -n \
  --arg ju "${HQ_JIRA_URL:-}"       --arg je "${HQ_JIRA_EMAIL:-}"  --arg jt "${HQ_JIRA_TOKEN:-}" \
  --arg gh "${HQ_GOCD_HOST:-}"      --arg gu "${HQ_GOCD_USER:-}"   --arg gt "${HQ_GOCD_TOKEN:-}" \
  --arg st "${HQ_SLACK_TOKEN:-}"    --arg sq "${HQ_SLACK_QUERY:-is:unread}" \
  --arg tu "${HQ_TIMETRACK_URL:-}"  --arg tt "${HQ_TIMETRACK_TOKEN:-}" \
  --argjson tb "${HQ_TIMETRACK_BOARD:-2}" \
  --arg cs "${HQ_CAL_SOURCE:-off}" --argjson cd "${HQ_CAL_DAYS:-2}" \
  '{
     jira:         { url: $ju, email: $je, token: $jt },
     gocd:         { host: $gh, user: $gu, token: $gt },
     slack:        { token: $st, query: $sq },
     timetracking: { url: $tu, token: $tt, taskBoard: $tb },
     calendar:     { source: $cs, days: $cd }
   }' > "$DEST"
chmod 600 "$DEST"

# The sync engine writes its snapshots OUTSIDE the mod folder (writes under
# mods/<name>/ trigger Herdr's hot reload and re-mount the panel).
mkdir -p "$HOME/.cache/herdr-command-center/logs"
echo "herdr.sh: wrote $DEST"
