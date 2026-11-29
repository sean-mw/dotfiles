# dotfiles

Shell, git, Neovim, Rex and Claude Code config for macOS and Linux, managed
with GNU Stow.

| Script | Does |
|---|---|
| `install.sh` | Homebrew, the Brewfile, stows `home/`, Claude Code, git identity |
| `phone.sh` | Rex on your phone over Tailscale, for this machine |

Both are safe to rerun.

## Install

Fork this repo, then:

```sh
git clone <your fork> ~/dotfiles
~/dotfiles/install.sh
```

Rerun it after pulling. Skip Homebrew's next steps about PATH, since
`.zshenv` handles that. An existing `~/.gitconfig` or `~/.zshrc` is merged
into its `.local` file. Stow stops on any other file in the way, such as an old
`~/.zshenv`. Move it aside, keep what you need in a `.local` file below, and
rerun.

## Per-machine config

The repo holds what every machine shares. Anything only one machine needs goes
in an untracked file in `~` that the shared config loads:

- `~/.zshrc.local`
- `~/.gitconfig.local`, which also holds the git identity
- `~/.Brewfile.local`, in Brewfile syntax

Keep secrets out of them.

## Phone

Run `phone.sh`. It shows a QR to scan with Rex on the phone. On a new tailnet
it stops with an error that HTTPS Certificates are off. Turn them on at
https://login.tailscale.com/admin/dns and rerun.

The phone can then open shells on this machine, with everything they can reach.
Keep Remote Control off in Rex on the Mac and the phone. It lets a connected
host drive that device.

If the Mac's Rex server needs a restart, run `rex server stop && rex server
start` in a terminal outside Rex, then quit and reopen the app. To remove a
host on the phone, use the command palette › Remove Host.

## Theme

Rex › Settings › Themes › Import Theme, then pick
`~/.config/rex/themes/catppuccin-mocha.conf` as the dark theme. Rex can't set
themes from its config yet. It matches nvim's built-in `catppuccin`.
