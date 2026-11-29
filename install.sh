#!/bin/bash
# Applies these dotfiles to this machine, macOS or Linux. Safe to rerun.
set -eu
cd "$(dirname "$0")"
# claude and rex land here, and bash doesn't read .zshenv
PATH=~/.local/bin:$PATH

if ! command -v brew >/dev/null; then
  # The installer never asks for a sudo password when non-interactive
  sudo -v
  NONINTERACTIVE=1 bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
fi
for brew in /opt/homebrew/bin/brew /home/linuxbrew/.linuxbrew/bin/brew; do
  [ -x $brew ] && eval "$($brew shellenv)"
done
brew bundle

# Not a link, since installers and cloud images write into ~/.zshrc
line="source $PWD/zsh/zshrc"
grep -qxF "$line" ~/.zshrc 2>/dev/null || echo "$line" >> ~/.zshrc

# A .gitconfig from before these dotfiles, or from a tool like gh, joins this
# machine's local config
if [ -f ~/.gitconfig ] && [ ! -L ~/.gitconfig ]; then
  cat ~/.gitconfig >> ~/.gitconfig.local
  rm ~/.gitconfig
fi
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
