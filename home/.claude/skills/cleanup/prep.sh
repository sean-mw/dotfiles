#!/bin/sh
set -eu

[ $# -eq 2 ] || { echo "usage: prep.sh SNAPSHOT ROOT" >&2; exit 2; }
snapshot=$1
root=$2

git checkout -q --detach "$snapshot"

# Ignored dirs like node_modules make the worktree runnable. Copy-on-write
# where the filesystem allows, so a large one costs little time or disk.
git -C "$root" ls-files --others --ignored --exclude-standard --directory |
while IFS= read -r path; do
  path=${path%/}
  case $path in .claude/worktrees | .claude/worktrees/*) continue ;; esac
  [ -e "$path" ] && continue
  mkdir -p "$(dirname "$path")"
  cp -c -R "$root/$path" "$path" 2>/dev/null ||
    cp -R --reflink=auto "$root/$path" "$path" 2>/dev/null ||
    cp -R "$root/$path" "$path"
done
