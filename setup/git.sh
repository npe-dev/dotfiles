#!/bin/bash
#
# Git setup: create ~/.gitconfig.local (identity, untracked) from the template.
# The shared ~/.gitconfig and ~/.git-hooks are symlinked by Stow (git package).
#
# Author: Nikolay Petrov
# License: MIT

source "$HOME/dotfiles/setup/common.sh"

LOCAL_CONFIG="$HOME/.gitconfig.local"
TEMPLATE="$HOME/dotfiles/git/gitconfig.local.example"

if [[ -f "$LOCAL_CONFIG" ]]; then
    success "$LOCAL_CONFIG already exists, leaving it untouched"
    return 0 2>/dev/null || exit 0
fi

if [[ ! -f "$TEMPLATE" ]]; then
    error "Template not found: $TEMPLATE"
    return 1 2>/dev/null || exit 1
fi

git_name="${GIT_NAME:-}"
git_email="${GIT_EMAIL:-}"

# Ask interactively unless provided via GIT_NAME / GIT_EMAIL
if [[ -t 0 ]]; then
    [[ -z "$git_name" ]] && read -r -p "Git user name: " git_name
    [[ -z "$git_email" ]] && read -r -p "Git email: " git_email
fi

if [[ -z "$git_name" || -z "$git_email" ]]; then
    warning "No git name/email given. Created $LOCAL_CONFIG with placeholders; edit it before committing."
    git_name="${git_name:-CHANGE ME}"
    git_email="${git_email:-change-me@example.com}"
fi

# Escape characters special to sed's replacement (\ & |)
esc() { printf '%s' "$1" | sed -e 's/[\\&|]/\\&/g'; }

sed -e "s|__GIT_NAME__|$(esc "$git_name")|" \
    -e "s|__GIT_EMAIL__|$(esc "$git_email")|" \
    "$TEMPLATE" > "$LOCAL_CONFIG"
chmod 600 "$LOCAL_CONFIG"
success "Created $LOCAL_CONFIG ($git_name <$git_email>)"
info "Add per-folder identities (includeIf) to $LOCAL_CONFIG if needed."
