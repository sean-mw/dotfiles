# dotfiles

My dotfiles for macOS, managed with GNU Stow.

## Install

Needs [Homebrew](https://brew.sh) and Rex. Rex is an invite-only beta, so it
isn't in the Brewfile yet.

```sh
git clone https://github.com/sean-mw/dotfiles.git ~/dotfiles
~/dotfiles/setup.sh
```

It stows everything, builds the agent VM and logs the VM in to GitHub.
Rerun it after Rex upgrades. If existing files block stow, run
`stow --adopt <package>`, then `git checkout .` to keep the repo's versions.

Still by hand, once:

- Rex › Settings › Remote Hosts › Add Remote Host, `ssh://lima-dev`. The app
  doesn't show hosts added from the CLI yet.
- In the VM, run `claude` and `/login`.
- For phone access, setup opens the Tailscale sign-in and shows a QR to scan
  with Rex on the phone. On a new tailnet it first reports that HTTPS
  Certificates are off. Turn them on at https://login.tailscale.com/admin/dns
  and rerun setup.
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

## Agent VM

Agents run unattended in a [Lima](https://lima-vm.io) VM (`vm/dev.yaml`) that
can't see the Mac's files or localhost. Rex on the Mac connects to it over
ssh. Inside, Claude runs with no permission prompts and can install or run
anything, so the worst an agent can do is wreck the VM, which setup rebuilds.

The VM's GitHub token can push code and open PRs on all your repos, but can't
change settings or Actions workflows, so it can't lift a repo's branch
protection. Keep Remote Control off in Rex on the Mac and the phone, since it
lets a connected host drive that device.

Provisioning reruns on every boot from the VM's own dotfiles clone, so
`git pull` there and `limactl restart dev` pick up Brewfile and dotfile
changes. Edits to `vm/dev.yaml` need a new VM (`limactl delete dev`, then
rerun setup), which gets a new Rex identity and has to be added to the app
again.
