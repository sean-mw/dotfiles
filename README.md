# dotfiles

My dotfiles for macOS, managed with GNU Stow.

## Install

Needs [Homebrew](https://brew.sh) and Rex. Rex is an invite-only beta, so it
isn't in the Brewfile yet.

```sh
git clone https://github.com/sean-mw/dotfiles.git ~/dotfiles
cd ~/dotfiles
brew bundle
# If existing files block stow, add --adopt, then git checkout . to keep the repo's versions
stow zsh git nvim rex
# Claude Code writes history and synced skills into ~/.claude, so link files, not folders
stow --no-folding claude
# Teach agents (Claude Code, Pi) to use Rex. Rerun after Rex upgrades
rex skill setup
```

Rex can't set themes from its config yet, so import it once by hand:
Settings › Themes › Import Theme, then pick
`~/.config/rex/themes/catppuccin-mocha.conf` as the dark theme. It's from
[catppuccin/ghostty](https://github.com/catppuccin/ghostty) and matches
nvim's built-in `catppuccin` colorscheme.

Machine-specific settings go in `~/.zshrc.local` (untracked).
