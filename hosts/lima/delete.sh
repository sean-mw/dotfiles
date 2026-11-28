#!/bin/bash
# Deletes a VM made by create.sh.
set -eu
name=${1:?usage: delete.sh NAME}
# Autostart relaunches the VM mid-delete, then recreates it from Lima's default
# template, which mounts the Mac's home
limactl autostart disable "$name"
limactl delete -f "$name"
