#!/bin/sh
set -eu

[ $# -eq 2 ] || { echo "usage: prep.sh SNAPSHOT ROOT" >&2; exit 2; }
snapshot=$1
root=$2

git checkout -q --detach "$snapshot"

# Ignored dirs like node_modules make the worktree runnable. Copy-on-write
# keeps a large one cheap in time and disk.
git -C "$root" -c core.quotePath=false ls-files --others --ignored --exclude-standard --directory |
while IFS= read -r path; do
  path=${path%/}
  # .claude holds agent worktrees, this one included.
  case $path in .claude | .claude/*) continue ;; esac
  [ -e "$path" ] && continue
  mkdir -p "$(dirname "$path")"
  cp -c -R "$root/$path" "$path" 2>/dev/null || {
    rm -rf "$path"
    cp -R "$root/$path" "$path" || echo "prep.sh: could not copy $path" >&2
  }
  # A copy that names the root, like a venv or a build cache, would still read
  # or write the user's files. Drop the top part holding it and let the
  # reviewer rebuild that.
  { grep -rlF -- "$root" "$path"; find "$path" -lname "$root/*"; } 2>/dev/null |
  while IFS= read -r hit; do
    rest=${hit#"$path"/}
    [ "$hit" = "$path" ] && echo "$path" || echo "$path/${rest%%/*}"
  done | sort -u |
  while IFS= read -r drop; do
    rm -rf "$drop"
    echo "prep.sh: skipped $drop, it points at $root. Rebuild it if you need it." >&2
  done
done
