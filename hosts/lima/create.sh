#!/bin/bash
# Creates a Lima VM on this Mac, then makes it an agent box. Safe to rerun.
set -eu
name=${1:-dev}
cd "$(dirname "$0")"

limactl list -q | grep -qx "$name" || limactl create --name "$name" --tty=false vm.yaml
limactl start "$name" --tty=false
limactl autostart enable "$name"

# Lima's ssh alias, lima-NAME. Include only works before any Host block
include='Include ~/.lima/*/ssh.config'
mkdir -p ~/.ssh
touch ~/.ssh/config
grep -qxF "$include" ~/.ssh/config || printf '%s\n%s\n' "$include" "$(cat ~/.ssh/config)" > ~/.ssh/config
# Lima reuses one ssh connection, opened while the shell was still bash.
# Close it so the next ssh logs in fresh and gets zsh
ssh -O exit "lima-$name" 2>/dev/null || true

exec ../../agent.sh "lima-$name"
