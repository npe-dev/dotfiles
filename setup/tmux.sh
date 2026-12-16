#!/bin/bash
#
# Tmux setup script (cross-platform)
# Installs tmux, the tmux plugin manager (tpm) and the plugins in ~/.tmux.conf.
#
# Author: Nikolay Petrov
# License: MIT

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/common.sh"

pkg_install tmux tmux

TPM_DIR="$HOME/.tmux/plugins/tpm"
if [[ -d "$TPM_DIR" ]]; then
    success "tpm already installed"
else
    info "Installing tpm..."
    git clone --depth 1 https://github.com/tmux-plugins/tpm "$TPM_DIR"
fi

# Install plugins listed in ~/.tmux.conf (needs the tmux package to be stowed first)
if [[ -f "$HOME/.tmux.conf" ]]; then
    "$TPM_DIR/bin/install_plugins" >/dev/null && success "tmux plugins installed"
else
    warning "~/.tmux.conf not found — stow the tmux package, then run: $TPM_DIR/bin/install_plugins"
fi

success "Tmux setup complete!"
