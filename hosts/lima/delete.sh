#!/bin/bash
# Deletes a VM made by create.sh.
set -eu
name=${1:?usage: delete.sh NAME}
# Autostart relaunches the VM mid-delete, then recreates it from Lima's default
# template, which mounts the Mac's home
limactl autostart disable "$name"
limactl delete -f "$name"
# Fails if the host was never added to Rex, which is fine
rex hosts remove "lima-$name" 2>/dev/null || true
echo "If phone.sh served it, remove its node at https://login.tailscale.com/admin/machines"
