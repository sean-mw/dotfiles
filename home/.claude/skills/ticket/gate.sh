#!/bin/sh
# Holds a fixer to its ticket. start records the tree, check judges the
# fixer's changes since then, undo reverts them, and accept makes the
# current suite output the baseline for the next ticket. See template.md.
set -eu

usage() { echo "usage: gate.sh start|check|undo|accept TICKET" >&2; exit 2; }
[ $# -eq 2 ] || usage
cmd=$1
ticket=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
cd "$(git rev-parse --show-toplevel)"
# Kept in .git so a ticket inside the work tree doesn't see its own state.
dir=$(git rev-parse --absolute-git-dir)/gate
mkdir -p "$dir"
state=$dir/$(printf '%s' "$ticket" | git hash-object --stdin)

field() { sed -n "s/^$1: *//p" "$ticket" | head -n 1; }

# A tree of the working dir, untracked files included. Built from HEAD in
# its own index, so the user's index and skip-worktree flags don't matter.
snapshot() (
  export GIT_INDEX_FILE="$state.index"
  rm -f "$GIT_INDEX_FILE"
  git read-tree HEAD
  git add -A
  git write-tree
  rm -f "$GIT_INDEX_FILE"
)

# Failure lines with numbers stripped, so timings don't count as new failures.
failures() { grep -iE 'fail|error' "$1" 2>/dev/null | sed 's/[0-9][0-9.]*//g' | sort -u; }

reject() {
  [ -s "$tmp/out" ] || return 0
  echo "REJECT: $1"
  sed 's/^/  /' "$tmp/out"
  fail=1
}

case $cmd in
start)
  printf '%s %s\n' "$(snapshot)" "$(git rev-parse HEAD)" > "$state"
  ;;
undo)
  read -r start _ < "$state"
  # Git moves the working dir from now back to start, removing added files
  # and the dirs they leave empty.
  export GIT_INDEX_FILE="$state.index"
  now=$(snapshot)
  git read-tree "$now"
  git update-index -q --refresh || :
  git read-tree -m -u "$now" "$start"
  rm -f "$GIT_INDEX_FILE"
  ;;
check)
  read -r start head < "$state"
  now=$(snapshot)
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  sed -n '/^scope:/,/^[^ ]/s/^ *- *//p' "$ticket" > "$tmp/scope"
  fail=

  git rev-parse HEAD | grep -vxF "$head" > "$tmp/out" || :
  reject "HEAD moved. Don't commit."

  # No rename detection, so both sides of a rename get checked.
  git diff --no-renames --name-only "$start" "$now" | grep -vxF -f "$tmp/scope" > "$tmp/out" || :
  reject "changed files outside scope:"

  skips='\.skip\(|(^|[^A-Za-z_])x(it|describe)\(|pytest\.mark\.(skip|xfail)|\|\| *true|eslint-disable|# *noqa|type: *ignore|@ts-(ignore|expect-error|nocheck)|#\[ignore\]|t\.Skip\(|shellcheck disable'
  git diff --no-renames -U0 "$start" "$now" | grep '^+[^+]' | grep -E "$skips" > "$tmp/out" || :
  reject "added lines that skip or silence a check:"

  if sh -c "$(field check)" > "$tmp/log" 2>&1; then
    : > "$tmp/out"
  else
    tail -n 20 "$tmp/log" > "$tmp/out"
  fi
  reject "the check still fails:"

  suite=$(field suite)
  if [ -n "$suite" ] && ! sh -c "$suite" > "$tmp/suite" 2>&1; then
    failures "$(field baseline)" > "$tmp/before"
    failures "$tmp/suite" | comm -13 "$tmp/before" - > "$tmp/out"
    reject "new failures in the suite:"
  fi

  [ -n "$fail" ] && exit 1
  echo PASS
  ;;
accept)
  # Without this, a later fixer could re-break what this one fixed and pass.
  sh -c "$(field suite)" > "$(field baseline)" 2>&1 || :
  rm -f "$state"
  ;;
*) usage ;;
esac
