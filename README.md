# dotfiles

Shell, git, Neovim, Rex and Claude Code config for macOS and Linux, managed
with GNU Stow. Optional scripts turn any ssh host into a box where agents run
unattended.

| Script | Runs | Does |
|---|---|---|
| `install.sh` | on any machine | Homebrew, the Brewfile, stows `home/`, Claude Code, git identity |
| `agent.sh HOST` | against an ssh host | makes HOST an agent box, see below |
| `phone.sh [HOST]` | on the Mac | Rex on your phone over Tailscale, for the Mac or HOST |
| `hosts/lima/create.sh [NAME]` | on a Mac | creates a Lima VM (default `dev`), then runs `agent.sh lima-NAME` |
| `hosts/lima/delete.sh NAME` | on a Mac | deletes it |

All of them are safe to rerun.

## Install

Fork this repo, then:

```sh
git clone <your fork> ~/dotfiles
~/dotfiles/install.sh
```

Rerun it after pulling. Skip Homebrew's next steps about PATH, since
`.zshenv` handles that. An existing `~/.gitconfig` is merged into
`~/.gitconfig.local`. Stow stops on any other file in the way, such as an old
`~/.zshenv`. Move it aside, keep what you need in a `.local` file below, and
rerun.

## Per-machine config

The repo holds what every machine shares. Anything only one machine needs goes
in an untracked file in `~` that the shared config loads:

- `~/.zshrc.local`
- `~/.gitconfig.local`, which also holds the git identity
- `~/.Brewfile.local`, in Brewfile syntax

`agent.sh` copies `.zshrc.local` and `.Brewfile.local` to its host on every
run, replacing the host's copies, and from git only your name and email. So
edit them on the Mac, keep secrets out of them, and guard anything that only
works on the Mac: `[[ $OSTYPE == darwin* ]]` in zsh and `if OS.mac?` in a
Brewfile.

## Agent boxes

`agent.sh HOST` sets up a Linux host with git, curl, zsh as its login shell and
passwordless sudo. It copies the `.local` files, clones this checkout's branch
from origin (push it first) or pulls on a rerun, installs the Rex server, runs
`install.sh` and asks for a GitHub token. Claude runs there with no permission
prompts and can install or run anything, so use a host you could wipe.

The token can push and open PRs on the repos of one account or org. It can't
change repo settings or Actions workflows, so it can't lift branch protection.
It can still overwrite any branch without protection. For a private fork, or
to use your own account instead of a token, install gh on the host and run
`gh auth login` first.

Then, once per host:

- Rex › Settings › Remote Hosts › Add Remote Host, `ssh://HOST`. The app
  doesn't show hosts added from the CLI yet.
- On the host, run `claude` and `/login` with the Claude account for that
  machine.

Keep Remote Control off in Rex on the Mac and the phone. It lets a connected
host drive that device.

### Lima

`create.sh [NAME]` makes a VM (`vm.yaml`) that can't see the Mac's files or
localhost, reachable as `lima-NAME`. To rebuild it, run `delete.sh NAME`, then
`create.sh` again. It gets a new Rex identity, so add it in the app again.

The VM's ports aren't forwarded to the Mac. To view a dev server running there,
use Rex's Forward Port. Mac services listening on all interfaces stay reachable
at the Mac's LAN IP, so bind dev servers to localhost or keep the macOS
firewall on.

To change memory or cpus on one Mac, set them in
`~/.lima/_config/override.yaml`. It applies to every Lima VM on that Mac and
takes effect on the next start.

A new kind of host gets its own `hosts/` folder whose `create.sh` ends by
running `agent.sh`. An existing machine needs only `agent.sh`.

## Phone

Run `phone.sh` on the Mac. With no HOST it serves the Mac. With HOST it serves
that agent box. On a new tailnet it stops with an error that HTTPS
Certificates are off. Turn them on at https://login.tailscale.com/admin/dns and
rerun.

Serve the Mac or agent hosts, not both. Rex lets in every device on your
Tailscale account, and an agent host counts as one, so agents could reach a
served Mac. `phone.sh` refuses when it can tell: serving a host while the Mac
is served, or the Mac while it has Lima VMs. Serving the Mac lets the phone
open shells on it, with everything they can reach.

If the Mac's Rex server needs a restart, run `rex server stop && rex server
start` in a terminal outside Rex, then quit and reopen the app. To remove a
host on the phone, use the command palette › Remove Host.

## Theme

Rex › Settings › Themes › Import Theme, then pick
`~/.config/rex/themes/catppuccin-mocha.conf` as the dark theme. Rex can't set
themes from its config yet. It matches nvim's built-in `catppuccin`.
