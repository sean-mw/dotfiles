#!/bin/bash
# Deletes a VM made by create.sh.
set -eu
name=${1:?usage: delete.sh NAME}
# Autostart relaunches the VM mid-delete, then recreates it from Lima's default
# template, which mounts the Mac's home
if limactl list -q | grep -qx "$name"; then
  # Errors if autostart was never enabled
  limactl autostart disable "$name" 2>/dev/null || true
  limactl delete -f "$name"
fi
# Fails if the host was never added to Rex, which is fine
rex hosts remove "lima-$name" 2>/dev/null || true
../../github.sh remove "lima-$name"
echo "If phone.sh served it, remove its node at https://login.tailscale.com/admin/machines"
