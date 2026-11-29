#!/bin/bash
# Applies these dotfiles to this machine, macOS or Linux. Safe to rerun.
set -eu
cd "$(dirname "$0")"
# claude and rex land here, and bash doesn't read .zshrc
PATH=~/.local/bin:$PATH

command -v brew >/dev/null || bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
for brew in /opt/homebrew/bin/brew /home/linuxbrew/.linuxbrew/bin/brew; do
  [ -x $brew ] && eval "$($brew shellenv)"
done
brew bundle

# A .gitconfig or .zshrc from before these dotfiles, or from a tool or cloud
# image, joins this machine's local config
for f in .gitconfig .zshrc; do
  if [ -f ~/$f ] && [ ! -L ~/$f ]; then
    cat ~/$f >> ~/$f.local
    rm ~/$f
  fi
done
# Real directories, so stow links what's inside them and tools writing there
# don't write into the repo
mkdir -p ~/.config ~/.claude/skills
stow home

if ! git config --global --includes user.email >/dev/null; then
  [ -t 0 ] || { echo "No git identity. Rerun in a terminal to set one." >&2; exit 1; }
  read -rp 'Git name: ' name
  read -rp 'Git email: ' email
  git config --file ~/.gitconfig.local user.name "$name"
  git config --file ~/.gitconfig.local user.email "$email"
fi

command -v claude >/dev/null || curl -fsSL https://claude.ai/install.sh | bash
# The Mac app only puts rex on PATH inside its own terminals
mac_rex="$HOME/Library/Application Support/com.superlogical.rex/RexServer/Versions/Current/Rex Server.app/Contents/MacOS/rex"
if [ -x "$mac_rex" ]; then mkdir -p ~/.local/bin && ln -sf "$mac_rex" ~/.local/bin/rex; fi
if command -v rex >/dev/null; then rex skill setup; fi
