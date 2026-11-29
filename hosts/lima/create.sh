#!/bin/bash
# Creates a Lima VM on this Mac, then makes it an agent box. Safe to rerun.
set -eu
name=${1:-dev}
cd "$(dirname "$0")"

limactl list -q | grep -qx "$name" || limactl create --name "$name" --tty=false vm.yaml
limactl start "$name" --tty=false
limactl autostart enable "$name"
# The VM disks are large, change constantly, and hold the host's GitHub token
tmutil addexclusion ~/.lima 2>/dev/null || true

# Lima's ssh alias, lima-NAME. Include only works before any Host block
include='Include ~/.lima/*/ssh.config'
mkdir -p ~/.ssh
touch ~/.ssh/config
grep -qxF "$include" ~/.ssh/config || printf '%s\n%s\n' "$include" "$(cat ~/.ssh/config)" > ~/.ssh/config
# Lima reuses one ssh connection, opened while the shell was still bash.
# Close it so the next ssh logs in fresh and gets zsh
ssh -O exit "lima-$name" 2>/dev/null || true

# A VM made some other way could see the Mac's files
if [ -n "$(ssh "lima-$name" findmnt -rn -t virtiofs,9p,fuse.sshfs)" ]; then
  echo "lima-$name mounts files from the Mac. Delete it or pick another NAME." >&2
  exit 1
fi
# Provisioning reruns each boot, so a first boot that failed, e.g. offline, gets a retry
# shellcheck disable=SC2016
provisioned() { ssh "lima-$name" 'getent passwd "$USER" | grep -q zsh$'; }
if ! provisioned; then
  limactl restart "$name" --tty=false
  ssh -O exit "lima-$name" 2>/dev/null || true
  provisioned || { echo "Provisioning failed: limactl shell $name sudo journalctl -b -o cat" >&2; exit 1; }
fi

exec ../../agent.sh "lima-$name"
