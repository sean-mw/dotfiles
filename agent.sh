#!/bin/bash
# Makes an ssh host an agent box, where Claude runs with no permission
# prompts. Only use a host you could wipe. Safe to rerun.
set -eu
host=${1:?usage: agent.sh HOST}
cd "$(dirname "$0")"

# sudo without a password, since the sudo below runs with no terminal to ask in
# shellcheck disable=SC2016
ssh "$host" '[ "$(uname)" = Linux ] && [ "$(basename "$SHELL")" = zsh ] && command -v git && command -v curl && sudo -n true' >/dev/null 2>&1 ||
  { echo "$host needs Linux, git, curl, zsh as the login shell and passwordless sudo" >&2; exit 1; }

for f in .zshrc.local .Brewfile.local; do
  [ -f ~/$f ] && scp -q ~/$f "$host:$f"
done
# Only the identity, since the rest of a Mac's git config, like signing, may not work on Linux
git config --global --includes --get-regexp '^user\.(name|email)$' |
  ssh "$host" 'while read -r k v; do git config --file ~/.gitconfig.local "$k" "$v"; done'

# https because the host has no ssh keys. A private repo needs gh auth login on the host first
url=$(git remote get-url origin | sed -E 's#^(ssh://)?git@github\.com[:/]#https://github.com/#')
# Follows this checkout's branch, so a branch can be tried on a host. Push it first
branch=$(git branch --show-current)
[ -n "$branch" ] || { echo "Check out a branch first" >&2; exit 1; }
b=$(printf %q "$branch")
# The merge stops rather than lose changes an agent left there
# shellcheck disable=SC2029
ssh "$host" "if [ -d ~/dotfiles ]; then cd ~/dotfiles && git fetch -q --prune origin && git switch -q $b && git merge -q --ff-only origin/$b; else git clone -q -b $b $(printf %q "$url") ~/dotfiles; fi"
# Before install.sh, so its rex skill setup finds rex
rex server install "ssh://$host" --yes
# shellcheck disable=SC2088
ssh -t "$host" '~/dotfiles/install.sh'

# Tokens from github.sh expire, so it keeps the host signed in
if [ "$(uname)" = Darwin ]; then ./github.sh add "$host"; fi
# Not gh auth setup-git, which would write into the repo through the
# ~/.gitconfig link. --replace-all since gh can leave several helpers
# shellcheck disable=SC2016
ssh "$host" 'git config --file ~/.gitconfig.local --replace-all credential.https://github.com.helper "!$(command -v gh) auth git-credential"'

ssh "$host" 'sudo mkdir -p /etc/claude-code && sudo tee /etc/claude-code/managed-settings.json >/dev/null' <<'EOF'
{
  "permissions": { "defaultMode": "bypassPermissions" },
  "skipDangerousModePermissionPrompt": true
}
EOF

cat <<EOF
Done. On a new host, also:
- Add ssh://$host in Rex › Settings › Remote Hosts, to open it from the app
- Run claude there and /login, before agents can run
EOF
