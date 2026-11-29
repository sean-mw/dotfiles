# dotfiles

Shell, git, Neovim, Rex and Claude Code config for macOS and Linux, managed
with GNU Stow. Optional scripts turn any ssh host into a box where agents run
unattended.

| Script | Runs | Does |
|---|---|---|
| `install.sh` | on any machine | Homebrew, the Brewfile, stows `home/`, Claude Code, git identity |
| `agent.sh HOST` | against an ssh host | makes HOST an agent box, see below |
| `github.sh login` | on the Mac | lets agent hosts use GitHub as you, see below |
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
`install.sh` and signs the host in to GitHub. Claude runs there with no
permission prompts and can install or run anything, so use a host you could
wipe. For a private fork, clone it to `~/dotfiles` on the host yourself before
the first run.

Then, once per host:

- Rex › Settings › Remote Hosts › Add Remote Host, `ssh://HOST`. The app
  doesn't show hosts added from the CLI yet.
- On the host, run `claude` and `/login` with the Claude account for that
  machine.

Keep Remote Control off in Rex on the Mac and the phone. It lets a connected
host drive that device.

### GitHub

Agents work on GitHub as you, through your own GitHub App. Their PRs and
comments show your avatar with the app's badge. Run `github.sh login` once per
Mac. It opens a prefilled page to create the app, then signs you in. For an
org, an org owner creates and installs the app.

Hosts get tokens that expire after 8 hours. The refresh token that mints them
stays in the Mac's Keychain, and a launchd job sends each host a new token
every 4 hours. A leaked token stops working within 8 hours. While the Mac
sleeps, hosts lose GitHub access once their token expires.

The app can push, open PRs and issues, and read CI results, on the repos it's
installed on. It can't change repo settings, branch protection or Actions
workflow files. Pushed code still runs the workflows a repo already has,
with that repo's secrets. Protect each main branch with a rule that requires a
PR, so agent work only lands through a PR you merge. To cut off every host at
once, revoke the app in GitHub › Settings › Applications › Authorized GitHub
Apps.

### Lima

`hosts/lima/create.sh [NAME]` makes a VM (`hosts/lima/vm.yaml`) that can't see
the Mac's files or localhost, reachable as `lima-NAME`. To rebuild it, run
`hosts/lima/delete.sh NAME`, then `create.sh` again. The new VM gets a new Rex
identity, so add it in the app again, and remove the old entry if the app
still lists it.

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
that agent box. It shows a QR to scan with Rex on the phone. On a new tailnet
it stops with an error that HTTPS Certificates are off. Turn them on at
https://login.tailscale.com/admin/dns and rerun.

Serve the Mac or agent hosts, not both. Rex lets in any device signed in to
your Tailscale account, and an agent host is one, so agents could reach a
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
