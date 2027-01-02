# dotfiles

Dotfiles for macOS. Everything in `home/` is linked into `~` with GNU
Stow.

## Install

Clone this repo:

```sh
git clone https://github.com/sean-mw/dotfiles.git ~/dotfiles
~/dotfiles/install.sh
```

Rerun it after pulling. An existing `~/.gitconfig` or `~/.zshrc` is merged
into its `.local` file. Stow stops on any other file in the way, such as an old
`~/.config/nvim/init.lua`. Move it aside, keep what you need in a `.local` file
below, and rerun.

## Per-machine config

The repo holds what every machine shares. Anything only one machine needs goes
in an untracked file in `~` that the shared config loads:

- `~/.zshrc.local`
- `~/.gitconfig.local`, which also holds the git identity
- `~/.Brewfile.local`
- `~/.pa.local.md`, which tells `/pa` where its ideas, calendar and note live

Keep secrets out of them.

## Phone

Run `phone.sh` in a Rex terminal. It shows a QR to scan with Rex on the phone. On a new tailnet
it stops with an error that HTTPS Certificates are off. Turn them on at
https://login.tailscale.com/admin/dns and rerun.

The phone can then open shells on this machine, with everything they can reach.

## Theme

Rex › Settings › Themes › Import Theme, then pick
`~/.config/rex/themes/catppuccin-mocha.conf` as the dark theme. Rex can't set
themes from its config yet. It matches nvim's built-in `catppuccin`.
