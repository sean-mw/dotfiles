#!/bin/sh
# Holds a fixer to its ticket. start records the tree, check judges the
# fixer's changes since then, undo reverts them, and accept makes the
# current suite output the baseline for the next ticket. See template.md.
set -eu

[ $# -eq 2 ] || { echo "usage: gate.sh start|check|undo|accept TICKET" >&2; exit 2; }
cmd=$1
ticket=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
cd "$(git rev-parse --show-toplevel)"
# Kept in .git so a ticket inside the work tree doesn't see its own state.
state=$(git rev-parse --absolute-git-dir)/gate/$(printf '%s' "$ticket" | git hash-object --stdin)
mkdir -p "$(dirname "$state")"

field() { sed -n "s/^$1: *//p" "$ticket" | head -n 1; }

# A tree of the working dir, untracked files included. A temp index leaves
# the user's alone.
snapshot() {
  index=$(mktemp)
  rm -f "$index"
  GIT_INDEX_FILE=$index git read-tree HEAD
  GIT_INDEX_FILE=$index git add -A
  GIT_INDEX_FILE=$index git write-tree
  rm -f "$index"
}

# Failure lines with numbers stripped, so timings don't count as new failures.
failures() { grep -iE 'fail|error' "$1" | sed 's/[0-9][0-9.]*//g' | sort -u; }

case $cmd in
start)
  printf '%s %s\n' "$(snapshot)" "$(git rev-parse HEAD)" > "$state"
  ;;
undo)
  read -r start _ < "$state"
  git diff --name-only "$start" "$(snapshot)" | while IFS= read -r f; do
    if git cat-file -e "$start:$f" 2>/dev/null; then
      git restore --source="$start" --worktree -- "$f"
    else
      rm -f "$f"
      rmdir -p "$(dirname "$f")" 2>/dev/null || :
    fi
  done
  ;;
check)
  read -r start head < "$state"
  now=$(snapshot)
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  sed -n '/^scope:/,/^[^ ]/s/^ *- *//p' "$ticket" > "$tmp/scope"
  fail=

  [ "$(git rev-parse HEAD)" = "$head" ] || { echo "REJECT: HEAD moved. Don't commit."; fail=1; }

  git diff --name-only "$start" "$now" | grep -vxF -f "$tmp/scope" > "$tmp/out" || :
  if [ -s "$tmp/out" ]; then
    echo "REJECT: changed files outside scope:"
    sed 's/^/  /' "$tmp/out"
    fail=1
  fi

  skips='\.skip\(|(^|[^A-Za-z_])x(it|describe)\(|pytest\.mark\.(skip|xfail)|\|\| *true|eslint-disable|# *noqa|type: *ignore|@ts-(ignore|expect-error|nocheck)|#\[ignore\]|t\.Skip\(|shellcheck disable'
  git diff -U0 "$start" "$now" | grep '^+[^+]' | grep -E "$skips" > "$tmp/out" || :
  if [ -s "$tmp/out" ]; then
    echo "REJECT: added lines that skip or silence a check:"
    sed 's/^/  /' "$tmp/out"
    fail=1
  fi

  if ! sh -c "$(field check)" > "$tmp/out" 2>&1; then
    echo "REJECT: the check still fails:"
    tail -n 20 "$tmp/out" | sed 's/^/  /'
    fail=1
  fi

  suite=$(field suite)
  if [ -n "$suite" ] && ! sh -c "$suite" > "$tmp/suite" 2>&1; then
    baseline=$(field baseline)
    if [ -f "$baseline" ]; then
      failures "$baseline" > "$tmp/before"
    else
      : > "$tmp/before"
    fi
    failures "$tmp/suite" | comm -13 "$tmp/before" - > "$tmp/out"
    if [ -s "$tmp/out" ]; then
      echo "REJECT: new failures in the suite:"
      sed 's/^/  /' "$tmp/out"
      fail=1
    fi
  fi

  [ -n "$fail" ] && exit 1
  echo PASS
  ;;
accept)
  # Without this, a later fixer could re-break what this one fixed and pass.
  sh -c "$(field suite)" > "$(field baseline)" 2>&1 || :
  rm -f "$state"
  ;;
*)
  echo "usage: gate.sh start|check|undo|accept TICKET" >&2
  exit 2
  ;;
esac
