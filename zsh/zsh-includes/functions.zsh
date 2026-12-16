# Cross-platform "copy to clipboard" (macOS pbcopy / Wayland / X11)
_clip () {
    if command -v pbcopy &>/dev/null; then
        pbcopy
    elif command -v wl-copy &>/dev/null; then
        wl-copy
    elif command -v xclip &>/dev/null; then
        xclip -selection clipboard
    elif command -v xsel &>/dev/null; then
        xsel --clipboard --input
    else
        cat > /dev/null
        echo "(no clipboard tool found — install wl-clipboard or xclip)" >&2
        return 1
    fi
}

ss () {
    PPWD=$PWD
    cd "$CLIENT_ROOT/docker-$CURRENT_APP" && ./stack "$@"
    cd "$PPWD"
}

obf () {
    if [[ -n "$1" ]]; then
        input="$1"
    else
        printf "Enter the string to encode: "
        read -s input
        echo
    fi

    encoded=$(echo -n "$input" | base64)
    echo "$encoded"
    echo -n "$encoded" | _clip
    echo "(Copied to clipboard)"
}

unobf () {
    if [[ -n "$1" ]]; then
        input="$1"
    else
        print -n "Enter the base64 string to decode: "
        read -s input
        echo
    fi

    if decoded=$(echo -n "$input" | base64 -d 2>/dev/null); then
        echo "$decoded"
        echo -n "$decoded" | _clip
        echo "(Copied to clipboard)"
    else
        echo "Error: Invalid base64 input."
    fi
}

lint() {
    composer lint "$1"
}

pstan() {
    vendor/bin/phpstan analyse --memory-limit=-1 "$1"
}

jj() {
    git fetch
    ticket_link="$1"
    ticket_identifier=$(echo "$ticket_link" | sed -E 's/^.*\/([A-Z]+-[0-9]+).*/\1/')
    git branch --all | grep "$ticket_identifier" | while IFS= read -r branch; do
        branch_name=$(echo "$branch" | sed 's#remotes/origin/##' | tr -d '[:space:]')
        echo "$branch_name"
    done

    if [ -z "$branch_name" ]; then
        echo "No branches found containing $ticket_identifier"
        return 1
    fi

    echo "Found branch containing $ticket_identifier: $branch_name"
    git checkout "$branch_name"
}

yml-validation() {
    export DEPLOYMENT=test
    export NAMESPACE=default
    export GO_PIPELINE_LABEL=latest
    export BACK_LARAVEL_WORKER_REPLICA_COUNT=1
    export BACK_LARAVEL_API_REPLICA_COUNT=1
    export FRONT_REPLICA_COUNT=1
    export CPU_LIMIT=100m
    export MEMORY_LIMIT=128Mi
    export CPU_REQUEST=50m
    export MEMORY_REQUEST=64Mi

    if [[ -z "$1" ]]; then
      echo "Usage: k8s-validate <file.yml> [file2.yml] ..."
      echo "       k8s-validate -d <directory>"
      return 1
    fi

    local ERRORS=0
    local FILES=()

    # Build file list if -d option is used
    if [[ "$1" == "-d" ]]; then
      if [[ -z "$2" ]]; then
        echo "Error: Directory path required after -d"
        return 1
      fi

      if [[ ! -d "$2" ]]; then
        echo "Error: Directory not found: $2"
        return 1
      fi

      # Find all yaml/yml files recursively
      while IFS= read -r -d '' file; do
        FILES+=("$file")
      done < <(find "$2" -type f \( -name "*.yml" -o -name "*.yaml" \) -print0)

      if [[ ${#FILES[@]} -eq 0 ]]; then
        echo "No YAML files found in: $2"
        return 1
      fi

      echo "Found ${#FILES[@]} YAML files in $2"
      echo "-----------------------------------"
    else
      FILES=("$@")
    fi

    for FILE in "${FILES[@]}"; do
      if [[ ! -f "$FILE" ]]; then
        echo "\033[0;31m✗\033[0m File not found: $FILE"
        ERRORS=$((ERRORS + 1))
        continue
      fi

      RENDERED=$(sed 's/{{\([^}]*\)}}/${\1}/g' "$FILE" | envsubst)

      if echo "$RENDERED" | kubeconform -strict -summary 2>&1; then
        echo "\033[0;32m✓\033[0m $FILE"
      else
        echo "\033[0;31m✗\033[0m $FILE"
        ERRORS=$((ERRORS + 1))
      fi
    done

    echo "-----------------------------------"
    if [[ $ERRORS -eq 0 ]]; then
      echo "\033[0;32mAll files valid!\033[0m"
    else
      echo "\033[0;31m$ERRORS file(s) failed validation\033[0m"
    fi

    return $ERRORS
}

purgeCache() {
    gto
    rm -rf tmp/cache/twig/*
    rm -rf tmp/cache/mustache/*
    rm -rf tmp/cache/translator/*
    cd -
}

kube() {
    local contexts
    contexts=($(kubectl config get-contexts -o name 2>/dev/null))

    if [[ ${#contexts[@]} -eq 0 ]]; then
        echo "No kubectl contexts found."
        return 1
    fi

    if [[ -n "$1" ]]; then
        if printf '%s\n' "${contexts[@]}" | grep -qx "$1"; then
            kubectl config use-context "$1"
        else
            echo "Context '$1' not found. Available clusters:"
            printf '  %s\n' "${contexts[@]}"
        fi
        return
    fi

    local current
    current=$(kubectl config current-context 2>/dev/null)

    echo "Available clusters:"
    for ctx in "${contexts[@]}"; do
        if [[ "$ctx" == "$current" ]]; then
            echo "  * $ctx (active)"
        else
            echo "    $ctx"
        fi
    done
}

# Shell into the first Running app-back-deployment pod (container app-back).
# Usage: kback [extra kubectl args, e.g. -n <namespace>]
kback() {
    local pod
    pod=$(kubectl get pods "$@" --no-headers 2>/dev/null \
        | grep app-back-deployment | grep Running | awk 'NR==1{print $1}')

    if [[ -z "$pod" ]]; then
        echo "No Running app-back-deployment pod found (context: $(kubectl config current-context 2>/dev/null))."
        return 1
    fi

    echo "Exec into $pod"
    kubectl exec -it "$@" "$pod" -c app-back -- bash
}

# Wrapper around aws-vault:
#  - `aws-vault exec` with no profile lists the available profiles.
#  - Inside an existing session, `aws-vault exec <profile>` (interactive)
#    replaces the current subshell instead of nesting a new one.
#  - Inside an existing session, `aws-vault exec <profile> -- cmd` runs cmd
#    with fresh credentials without touching the current shell's env.
aws-vault() {
    if [[ "$1" != "exec" ]]; then
        command aws-vault "$@"
        return
    fi

    # Find the profile (first positional arg after `exec`, skipping flags and
    # their values) and whether a command / non-shell mode was requested.
    local profile="" arg skip_next=0 interactive=1
    for arg in "${@:2}"; do
        if (( skip_next )); then skip_next=0; continue; fi
        case "$arg" in
            --) interactive=0; break ;;
            -d|--duration|--region|-t|--mfa-token|--prompt|--backend) skip_next=1 ;;
            -j|--json|-s|--server|--ec2-server|--ecs-server|--stdout) interactive=0 ;;
            -*) ;;
            *)
                if [[ -z "$profile" ]]; then
                    profile="$arg"
                else
                    interactive=0; break   # `exec <profile> cmd ...` without --
                fi
                ;;
        esac
    done

    if [[ -z "$profile" ]]; then
        echo "Available profiles:"
        command aws-vault list 2>/dev/null | awk 'NR>2 {print "  " $1}'
        return 0
    fi

    # Not inside a session: nothing to clean up.
    if [[ -z "$AWS_VAULT" ]]; then
        command aws-vault "$@"
        return
    fi

    local -a aws_vars=(AWS_VAULT AWS_REGION AWS_DEFAULT_REGION
                       AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
                       AWS_SESSION_TOKEN AWS_SECURITY_TOKEN
                       AWS_CREDENTIAL_EXPIRATION)

    if (( interactive )); then
        [[ "$AWS_VAULT" == "$profile" ]] \
            && echo "Already in $AWS_VAULT context. Refreshing..." \
            || echo "Switching from $AWS_VAULT to $profile..."
        unset "${aws_vars[@]}"
        # Replace this aws-vault subshell rather than stacking another one.
        exec aws-vault "$@"
    else
        # One-off command: clear vars only for the child, keep this shell's session.
        ( unset "${aws_vars[@]}"; command aws-vault "$@" )
    fi
}

# Switch between Claude Code subscription profiles (bedrock vs session)
# Patches ~/.claude/settings.json — restart Claude Code after switching.
claude_use() {
    local SETTINGS="$HOME/.claude/settings.json"
    local ACTIVE_FILE="$HOME/.claude/active-profile"
    local profile="${1:-}"

    if [ -z "$profile" ]; then
        local current=""
        [ -f "$ACTIVE_FILE" ] && current=$(cat "$ACTIVE_FILE")
        echo "Active profile: ${current:-unknown}"
        echo "Usage: claude_use [bedrock|session]"
        return 0
    fi

    case "$profile" in
        bedrock)
            if [ -z "$CLAUDE_BEDROCK_VAULT_PROFILE" ]; then
                echo "Error: CLAUDE_BEDROCK_VAULT_PROFILE is not set (see config / config.example)."
                return 1
            fi
            local cred_export="aws-vault exec ${CLAUDE_BEDROCK_VAULT_PROFILE} --json | jq '{Credentials: {AccessKeyId: .AccessKeyId, SecretAccessKey: .SecretAccessKey, SessionToken: .SessionToken}}'"
            jq --arg ce "$cred_export" \
               --arg region "$CLAUDE_BEDROCK_REGION" \
               --arg model "$CLAUDE_BEDROCK_MODEL" \
               --arg opus "$CLAUDE_BEDROCK_OPUS_MODEL" \
               --arg sonnet "$CLAUDE_BEDROCK_SONNET_MODEL" \
               --arg haiku "$CLAUDE_BEDROCK_HAIKU_MODEL" '
              .awsCredentialExport = $ce
              | .env = {
                  "CLAUDE_CODE_USE_BEDROCK": "1",
                  "AWS_REGION": $region,
                  "ANTHROPIC_MODEL": $model,
                  "ANTHROPIC_DEFAULT_OPUS_MODEL": $opus,
                  "ANTHROPIC_DEFAULT_SONNET_MODEL": $sonnet,
                  "ANTHROPIC_DEFAULT_HAIKU_MODEL": $haiku
                }
            ' "$SETTINGS" > "${SETTINGS}.tmp" && mv "${SETTINGS}.tmp" "$SETTINGS"
            echo "bedrock" > "$ACTIVE_FILE"
            echo "Switched to: bedrock (aws-vault + Bedrock models)"
            ;;
        session)
            jq 'del(.awsCredentialExport) | del(.env)' \
                "$SETTINGS" > "${SETTINGS}.tmp" && mv "${SETTINGS}.tmp" "$SETTINGS"
            echo "session" > "$ACTIVE_FILE"
            echo "Switched to: session (Claude.ai subscription)"
            ;;
        *)
            echo "Unknown profile: $profile (available: bedrock, session)"
            return 1
            ;;
    esac
}

# Open an aws-vault session matching the current kubectl context (infra vs prod).
# Extra args are passed through, e.g. `awsauth --duration 8h` or `awsauth -- kubectl get pods`.
awsauth() {
    local current_context profile
    current_context=$(kubectl config current-context 2>/dev/null)

    if [[ -z "$current_context" ]]; then
        echo "No kubectl context found, defaulting to prod profile"
        profile=prod
    elif [[ "$current_context" == *infra* ]]; then
        echo "Detected infra cluster, using infra profile"
        profile=infra
    else
        echo "Detected non-infra cluster ($current_context), using prod profile"
        profile=prod
    fi

    # Flags before the profile, `--` and anything after it stay after.
    local -a flags=() rest=()
    while (( $# )) && [[ "$1" != "--" ]]; do flags+=("$1"); shift; done
    rest=("$@")
    aws-vault exec "${flags[@]}" "$profile" "${rest[@]}"
}

# Switch kubectl context, then make sure we're in a matching aws-vault session.
# Skips the login when already in a valid session for that profile.
# Extra args go to aws-vault, e.g. `prodkube --duration 8h`.
_kube_vault() {
    local context="$1" profile="$2"; shift 2
    kubectl config use-context "$context" || return

    if [[ "$AWS_VAULT" == "$profile" && -n "$AWS_CREDENTIAL_EXPIRATION" \
          && "$AWS_CREDENTIAL_EXPIRATION" > "$(date -u +%Y-%m-%dT%H:%M:%SZ)" ]]; then
        echo "Already in aws-vault $profile session (expires $AWS_CREDENTIAL_EXPIRATION)"
        return 0
    fi
    aws-vault exec "$@" "$profile"
}

prodkube()  { _kube_vault prod  prod  "$@"; }
infrakube() { _kube_vault infra infra "$@"; }
