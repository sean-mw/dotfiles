#!/bin/sh
# Runs an agent on a ticket and holds it to the ticket. The agent can read
# anything but edit only the files in scope and run only the listed
# commands, so it can't touch the check or commit. See template.md.
set -eu

usage() { echo "usage: run.sh run TICKET [REASON] | accept TICKET | undo TICKET" >&2; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
[ $# -ge 2 ] || usage
cmd=$1
ticket=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
reason=${3:-}
cd "$(git rev-parse --show-toplevel)"
dir=$(git rev-parse --absolute-git-dir)/ticket
mkdir -p "$dir"
state=$dir/$(printf '%s' "$ticket" | git hash-object --stdin)
tries=3
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

field() { sed -n "s/^$1: *//p" "$ticket" | head -n 1; }
list() { sed -n "/^$1:/,/^[^ ]/s/^ *- *//p" "$ticket"; }

# Failure lines with numbers stripped, so timings don't count as new failures.
failures() { grep -iE 'fail|error' "$1" 2>/dev/null | sed 's/[0-9][0-9.]*//g' | sort -u; }

# The agent's changes: scope files against the index, which holds every
# accepted ticket, plus new files in full.
diffs() {
  list scope | while IFS= read -r f; do
    if git ls-files --error-unmatch -- "$f" > /dev/null 2>&1; then
      git --no-pager diff --no-color -- "$f"
    elif [ -f "$f" ]; then
      echo "+++ new file $f"
      sed 's/^/+/' "$f"
    fi
  done
}

reject() {
  [ -s "$tmp/out" ] || return 0
  echo "$1" >> "$tmp/reasons"
  sed 's/^/  /' "$tmp/out" >> "$tmp/reasons"
}

gate() {
  : > "$tmp/reasons"

  skips='\.skip\(|(^|[^A-Za-z_])x(it|describe)\(|pytest\.mark\.(skip|xfail)|\|\| *true|eslint-disable|# *noqa|type: *ignore|@ts-(ignore|expect-error|nocheck)|#\[ignore\]|t\.Skip\(|shellcheck disable'
  diffs | grep '^+[^+]' | grep -E "$skips" > "$tmp/out" || :
  reject "Added lines that skip or silence a check:"

  if sh -c "$(field check)" > "$tmp/log" 2>&1; then
    : > "$tmp/out"
  else
    tail -n 20 "$tmp/log" > "$tmp/out"
  fi
  reject "The check still fails:"

  suite=$(field suite)
  if [ -n "$suite" ] && ! sh -c "$suite" > "$tmp/suite" 2>&1; then
    failures "$(field baseline)" > "$tmp/before"
    failures "$tmp/suite" | comm -13 "$tmp/before" - > "$tmp/out"
    reject "New failures in the suite:"
  fi

  [ ! -s "$tmp/reasons" ]
}

# Runs or resumes the agent session ($1, empty for a new one) with prompt $2,
# saves its reply in $tmp/reply, and prints the session id.
agent() {
  sid=$1 prompt=$2
  set -- Read Grep Glob
  while IFS= read -r f; do
    [ -n "$f" ] && set -- "$@" "Edit($f)"
  done <<EOF
$(list scope)
EOF
  while IFS= read -r c; do
    [ -n "$c" ] && set -- "$@" "Bash($c)"
  done <<EOF
$(field check)
$(field suite)
$(list allow)
EOF
  schema=$(cat "$here/reply.schema.json")
  if [ -n "$sid" ]; then
    claude -p --resume "$sid" "$prompt" --json-schema "$schema" --output-format json --allowedTools "$@" > "$tmp/agent"
  else
    claude -p "$prompt" --json-schema "$schema" --output-format json --allowedTools "$@" > "$tmp/agent"
  fi
  jq -e '.is_error == false and .structured_output != null' "$tmp/agent" > /dev/null || { jq -r '.result // .' "$tmp/agent" >&2; exit 1; }
  jq '.structured_output' "$tmp/agent" > "$tmp/reply"
  jq -r '.session_id' "$tmp/agent"
}

case $cmd in
run)
  if [ -n "$reason" ]; then
    [ -f "$state" ] || { echo "run.sh: no session for this ticket yet" >&2; exit 2; }
    read -r sid n < "$state"
    msg="Your change was rejected: $reason"
  else
    sid='' n=0
    msg="$(cat "$ticket")

You can read any file, edit or create only the files in scope, and run only the check, the suite and any allowed commands. If the clean change needs something outside scope, or the check itself looks wrong, stop and propose what should change instead of working around it."
  fi
  while [ "$n" -lt "$tries" ]; do
    n=$((n + 1))
    sid=$(agent "$sid" "$msg")
    echo "$sid $n" > "$state"
    # A stop is the agent following the ticket, so don't retry it.
    if [ "$(jq -r .status "$tmp/reply")" = stop ]; then
      echo "STOP on attempt $n"
      jq -r '.summary, "Proposal: " + .proposal' "$tmp/reply"
      exit 3
    fi
    if gate; then
      echo "PASS on attempt $n"
      jq -r '.summary, ((.concerns // [])[] | "Concern: " + .)' "$tmp/reply"
      diffs
      exit 0
    fi
    msg="Your change was rejected:
$(cat "$tmp/reasons")"
  done
  echo "FAIL after $tries attempts"
  jq -r .summary "$tmp/reply"
  cat "$tmp/reasons"
  exit 1
  ;;
accept)
  list scope | while IFS= read -r f; do
    if [ -e "$f" ]; then git add -- "$f"; fi
  done
  # Without this, a later ticket could re-break what this one fixed and pass.
  suite=$(field suite)
  if [ -n "$suite" ]; then sh -c "$suite" > "$(field baseline)" 2>&1 || :; fi
  rm -f "$state"
  ;;
undo)
  list scope | while IFS= read -r f; do
    if git ls-files --error-unmatch -- "$f" > /dev/null 2>&1; then
      git restore --worktree -- "$f"
    else
      rm -f "$f"
    fi
  done
  rm -f "$state"
  ;;
*) usage ;;
esac
