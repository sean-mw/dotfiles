#!/bin/bash
set -eu
cd "$(dirname "$0")"
# bash doesn't read .zshrc
PATH=~/.local/bin:/opt/homebrew/bin:$PATH

command -v brew >/dev/null || bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
brew bundle

# Stow won't replace real files
for f in .gitconfig .zshrc; do
  if [ -f ~/$f ] && [ ! -L ~/$f ]; then
    cat ~/$f >> ~/$f.local
    rm ~/$f
  fi
done
# Real directories, so tools writing there don't write into the repo
mkdir -p ~/.config ~/.claude/skills ~/.playwright
stow home

if ! git config --global --includes user.email >/dev/null; then
  read -rp 'Git name: ' name
  read -rp 'Git email: ' email
  git config --file ~/.gitconfig.local user.name "$name"
  git config --file ~/.gitconfig.local user.email "$email"
fi

command -v claude >/dev/null || curl -fsSL https://claude.ai/install.sh | bash
claude mcp get linear >/dev/null 2>&1 || claude mcp add --scope user --transport http linear https://mcp.linear.app/mcp
command -v playwright-cli >/dev/null || npm install -g @playwright/cli@latest
playwright-cli install --skills --global
if command -v rex >/dev/null; then rex skill setup; fi
