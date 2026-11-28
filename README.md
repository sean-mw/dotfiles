# dotfiles

My dotfiles for macOS, managed with GNU Stow.

## Install

Needs [Homebrew](https://brew.sh) and Rex. Rex is an invite-only beta, so it
isn't in the Brewfile yet.

```sh
git clone https://github.com/sean-mw/dotfiles.git ~/dotfiles
~/dotfiles/setup.sh
```

It stows everything, builds the sandbox VM and logs the VM in to GitHub.
Rerun it after Rex upgrades. If existing files block stow, run
`stow --adopt <package>`, then `git checkout .` to keep the repo's versions.

Still by hand, once:

- Rex › Settings › Remote Hosts › Add Remote Host, `ssh://lima-dev`. The app
  doesn't show hosts added from the CLI yet.
- In the VM, run `claude` and `/login`.
- For phone access, turn on HTTPS Certificates at
  https://login.tailscale.com/admin/dns, sign in with the link from
  `rex -S dev server status`, then scan the QR from `rex server tailscale pair`
  run in the VM. Keep Remote Control off in the iOS app too.
- Rex › Settings › Themes › Import Theme, then pick
  `~/.config/rex/themes/catppuccin-mocha.conf` as the dark theme. Rex can't
  set themes from its config yet. It's from
  [catppuccin/ghostty](https://github.com/catppuccin/ghostty) and matches
  nvim's built-in `catppuccin` colorscheme.

Machine-specific settings go in `~/.zshrc.local` and `~/.gitconfig.local`
(untracked). For a work machine, put the work email in `~/.gitconfig.local`
before running setup, which copies it into the VM:

```sh
git config --file ~/.gitconfig.local user.email you@work.com
```

## Sandbox VM

Agents run unattended in a [Lima](https://lima-vm.io) VM (`vm/dev.yaml`) that
can't see the Mac's files or localhost. Rex on the Mac connects to it over
ssh. Inside, the same dotfiles are stowed and Claude's sandbox is enforced by
`/etc/claude-code/managed-settings.json`.

The VM's GitHub token can push code and open PRs on all your repos, but can't
change settings or Actions workflows, so it can't lift a repo's branch
protection. Keep Rex's Remote Control off, since it lets a connected host
drive the Mac.

Provisioning reruns on every boot from the VM's own dotfiles clone, so
`git pull` there and `limactl restart dev` pick up Brewfile and dotfile
changes. Edits to `vm/dev.yaml` need a new VM (`limactl delete dev`, then
rerun setup), which gets a new Rex identity and has to be added to the app
again.
