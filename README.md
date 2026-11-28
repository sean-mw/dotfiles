# dotfiles

My dotfiles for macOS, managed with GNU Stow.

## Install

```sh
git clone git@github.com:sean-mw/dotfiles.git ~/dotfiles
cd ~/dotfiles
brew bundle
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
