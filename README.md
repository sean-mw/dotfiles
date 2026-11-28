# dotfiles

My dotfiles for macOS, managed with GNU Stow.

## Install

```sh
git clone git@github.com:sean-mw/dotfiles.git ~/dotfiles
cd ~/dotfiles
brew bundle
stow zsh git nvim claude rex
```

Machine-specific settings go in `~/.zshrc.local` (untracked).
