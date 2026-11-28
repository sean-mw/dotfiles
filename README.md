# dotfiles

Shell, git, Neovim, Rex and Claude Code config for macOS
and Linux, managed with GNU Stow. Optional scripts turn any ssh host into a
box where agents run unattended.

| Script | Runs | Does |
|---|---|---|
| `install.sh` | on any machine | Homebrew, the Brewfile, stows `home/`, Claude Code, git identity |
| `agent.sh HOST` | against an ssh host | makes HOST an agent box, see below |
| `phone.sh [HOST]` | on the Mac | Rex on your phone over Tailscale, for the Mac or HOST |
| `hosts/lima/create.sh [NAME]` | on a Mac | creates a Lima VM, then runs `agent.sh lima-NAME` |
| `hosts/lima/delete.sh NAME` | on a Mac | deletes it |

All of them are safe to rerun.

## Install

Fork this repo, then:

```sh
git clone <your fork> ~/dotfiles
~/dotfiles/install.sh
```

It asks for your git name and email the first time. Rerun it after pulling.
Homebrew's next steps about PATH can be skipped, since `.zshenv` does that.
Stow reports any existing file in the way, such as an old `~/.zshenv`. Move
its contents into the matching `.local` file below, or `~/.zshrc.local` for
zsh, and rerun.

## Per-machine config

The repo holds what every machine shares. Anything only one machine needs goes
in an untracked file next to the shared one, which loads it last:

- `~/.zshrc.local`
- `~/.gitconfig.local`, which also holds the git identity
- `~/.Brewfile.local`, in Brewfile syntax

These hold config, never secrets. Keep those in a password manager.
`agent.sh` copies them to its host, so guard anything that only works on the
Mac: `[[ $OSTYPE == darwin* ]]` in zsh, `if OS.mac?` in a Brewfile, and in
git a separate file loaded only under `/Users`:

```ini
[includeIf "gitdir:/Users/"]
	path = ~/.gitconfig.mac
```

## Agent boxes

`agent.sh HOST` sets up any ssh host with git, curl and zsh as its login
shell. It clones your fork there, copies the `.local` files, runs
`install.sh`, installs the Rex server and asks for a GitHub token. Claude runs
there with no permission prompts and can install or run anything, so use a
host you could wipe.

The token can push and open PRs on the repos of one account or org. It can't
change repo settings or Actions workflows, so it can't lift branch protection.
Anything it can push to without protection it can still overwrite. If you'd
rather use your own account, run `gh auth login` on the host first and
`agent.sh` skips the token.

Then, once per host:

- Rex › Settings › Remote Hosts › Add Remote Host, `ssh://HOST`. The app
  doesn't show hosts added from the CLI yet.
- On the host, run `claude` and `/login`, using the account that matches the
  machine.

Keep Remote Control off in Rex on the Mac and the phone, since it lets a
connected host drive that device.

### Lima

`hosts/lima/create.sh` makes a VM (`hosts/lima/vm.yaml`) that can't see the
Mac's files or localhost, and is reachable as `lima-NAME`. To rebuild it, run
`hosts/lima/delete.sh NAME`, then `create.sh` again. It gets a new Rex
identity, so add it in the app again. Per-Mac memory or cpus go in
`~/.lima/_config/override.yaml`.

Another kind of host gets its own folder in `hosts/`, with a `create.sh`
that ends by running `agent.sh`. A machine you already have needs only
`agent.sh`.

## Phone

Run `phone.sh` on the Mac. Alone it serves the Mac itself, and `phone.sh
HOST` serves an agent box. It opens the Tailscale sign-in and shows a QR to
scan with Rex on the phone. On a new tailnet it first reports that HTTPS
Certificates are off. Turn them on at https://login.tailscale.com/admin/dns
and rerun.

Only your own tailnet devices get in. Serving the Mac lets the phone open
shells on it, with everything they can reach. That is separate from Rex's
Remote Control setting, which stays off.

To restart the Mac's Rex server, run `rex server stop && rex server start`
in a terminal outside Rex, then quit and reopen the app. To remove a host on
the phone, use the command palette › Remove Host.

## Theme

Rex › Settings › Themes › Import Theme, then pick
`~/.config/rex/themes/catppuccin-mocha.conf` as the dark theme. Rex can't set
themes from its config yet. It matches nvim's built-in `catppuccin`.
