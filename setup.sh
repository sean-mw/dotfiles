#!/bin/sh
# Sets up this Mac and the sandbox VM. Safe to rerun.
set -eu
cd "$(dirname "$0")"

command -v brew >/dev/null || { echo "Install Homebrew first: https://brew.sh" >&2; exit 1; }
command -v rex >/dev/null || { echo "Install Rex first" >&2; exit 1; }

brew bundle
stow zsh git nvim rex
stow --no-folding claude
rex skill setup

# Sandbox VM
if ! limactl list -q | grep -qx dev; then
  limactl start --name dev --tty=false vm/dev.yaml
elif [ "$(limactl list dev --format '{{.Status}}')" != Running ]; then
  limactl start dev --tty=false
fi
# limactl start reports READY even when provisioning failed
limactl shell dev sudo journalctl -b -o cat | grep -q 'LIMA.*Exiting with code 0' || {
  echo "VM provisioning failed: limactl shell dev sudo journalctl -b -o cat" >&2
  exit 1
}
limactl autostart enable dev

# Lima's ssh alias, lima-dev. Include only works before any Host block
include='Include ~/.lima/*/ssh.config'
mkdir -p ~/.ssh
touch ~/.ssh/config
if ! grep -qxF "$include" ~/.ssh/config; then
  printf '%s\n%s\n' "$include" "$(cat ~/.ssh/config)" > ~/.ssh/config
fi

rex hosts list | grep -q '^dev ' || rex server install ssh://lima-dev --label dev --yes
ssh lima-dev "zsh -ic 'rex skill setup'"
# So agents commit as this machine's identity, e.g. a work email
[ ! -f ~/.gitconfig.local ] || scp -q ~/.gitconfig.local lima-dev:

# The VM gets a token that can push code and open PRs, but can't change repo
# settings or Actions workflows. GitHub has no API to create one
if ! ssh lima-dev "zsh -ic 'gh auth status'" >/dev/null 2>&1; then
  echo "Creating a GitHub token for the VM. Choose All repositories, then Generate."
  # Named per Mac so a lost machine's token can be revoked alone. Names max out at 40 chars
  name=$(printf 'lima-dev-%s' "$(scutil --get LocalHostName)" | cut -c1-40)
  open "https://github.com/settings/personal-access-tokens/new?name=$name&description=Sandbox+VM+agents&expires_in=none&contents=write&pull_requests=write"
  printf 'Paste the token: '
  stty -echo
  read -r token
  stty echo
  echo
  printf '%s\n' "$token" | ssh lima-dev "zsh -ic 'gh auth login --with-token'"
fi

echo "Done. Still by hand: add ssh://lima-dev in Rex's Remote Hosts, and run claude /login in the VM."
