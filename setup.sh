#!/bin/bash
# Sets up this Mac and the agent VM. Safe to rerun.
set -eu
cd "$(dirname "$0")"

command -v brew >/dev/null || { echo "Install Homebrew first: https://brew.sh" >&2; exit 1; }
command -v rex >/dev/null || { echo "Install Rex first" >&2; exit 1; }

brew bundle
stow zsh git nvim rex
stow --no-folding claude
rex skill setup

# Agent VM
limactl list -q | grep -qx dev || limactl create --name dev --tty=false vm/dev.yaml
limactl start dev --tty=false
# limactl start reports READY even when provisioning failed
provisioned() { limactl shell dev sudo journalctl -b -o cat | grep -q 'LIMA.*Exiting with code 0'; }
if ! provisioned; then
  limactl restart dev --tty=false
  provisioned || { echo "VM provisioning failed: limactl shell dev sudo journalctl -b -o cat" >&2; exit 1; }
fi
limactl autostart enable dev

# Lima's ssh alias, lima-dev. Include only works before any Host block
include='Include ~/.lima/*/ssh.config'
mkdir -p ~/.ssh
touch ~/.ssh/config
grep -qxF "$include" ~/.ssh/config || printf '%s\n%s\n' "$include" "$(cat ~/.ssh/config)" > ~/.ssh/config
# Lima's shared ssh connection opened before provisioning switched to zsh, and
# sessions reusing it get bash, which lacks the PATH from .zshenv
ssh -O exit lima-dev 2>/dev/null || true

# Rerunning installs the current Rex in the VM
rex server install ssh://lima-dev --yes
ssh lima-dev rex skill setup
# Only the identity, since the rest of a work config may be Mac-only, e.g. signing
if [ -f ~/.gitconfig.local ]; then
  git config --file ~/.gitconfig.local --get-regexp '^user\.(name|email)$' |
    ssh lima-dev 'while read -r k v; do git config --file ~/.gitconfig.local "$k" "$v"; done'
fi

# The VM gets a token that can push code and open PRs, but can't change repo
# settings or Actions workflows. GitHub has no API to create one
if ! ssh lima-dev gh auth status >/dev/null 2>&1; then
  echo "Creating a GitHub token for the VM. Choose All repositories, then Generate."
  # Per Mac so one can be revoked alone, dated because names must be unique. Max 40 chars
  name="lima-dev-$(scutil --get LocalHostName | cut -c1-22)-$(date +%Y%m%d)"
  open "https://github.com/settings/personal-access-tokens/new?name=$name&description=Agent+VM&expires_in=none&contents=write&pull_requests=write"
  read -rsp 'Paste the token: ' token
  echo
  [ -n "$token" ] || { echo "No token pasted. Rerun to try again." >&2; exit 1; }
  printf '%s\n' "$token" | ssh lima-dev gh auth login --with-token
fi

# Phone access over Tailscale. On only re-enables it after an error, such as
# the tailnet's HTTPS Certificates being off
ssh lima-dev rex server tailscale on >/dev/null
tailscale() { rex -S lima-dev server status | sed -n '/^tailscale:/,$p'; }
if ! tailscale | grep -q 'https: https://'; then
  for _ in $(seq 60); do
    status=$(tailscale)
    case $status in
      *"https: https://"*) ssh -t lima-dev rex server tailscale pair; break ;;
      *error:*) echo "$status" >&2; break ;;
    esac
    url=$(sed -n 's/^ *authenticate: //p' <<<"$status")
    if [ -n "$url" ] && [ "$url" != "${opened:-}" ]; then
      echo "Sign in to Tailscale for phone access. The QR to scan with Rex on the"
      echo "phone shows once Tailscale issues the certificate, about a minute after."
      open "$url"
      opened=$url
    fi
    sleep 3
  done
fi

echo "Done. Finish the by-hand steps in the README."
