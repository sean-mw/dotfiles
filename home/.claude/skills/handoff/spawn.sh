#!/bin/sh
# Usage: spawn.sh SLUG main|stack|none < brief
set -eu

[ $# -eq 2 ] || { echo "usage: spawn.sh SLUG main|stack|none < brief" >&2; exit 2; }
slug=$1
base=$2
brief=$(cat)
[ -n "$brief" ] || { echo "spawn.sh: empty brief on stdin" >&2; exit 2; }

# The new tab gets a login env, which lacks the PATH entries .zshrc adds.
claude=$(command -v claude)
dir=$(git rev-parse --show-toplevel 2>/dev/null || pwd)

case $base in
  main) set -- -w "$slug" ;;
  stack) set -- -w "$slug" --settings '{"worktree":{"baseRef":"head"}}' ;;
  none) set -- ;;
  *) echo "spawn.sh: base must be main, stack or none" >&2; exit 2 ;;
esac

exec rex window new "$slug" -c "$dir" --focus=false --json -- "$claude" -n "$slug" "$@" "$brief"
