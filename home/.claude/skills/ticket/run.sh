#!/bin/sh
# Runs an agent on a ticket and holds it to the ticket. The agent can read
# anything but edit only the files in scope and run only the ticket's
# commands, so it can't touch the check or commit. See template.md.
set -eu

usage() { echo "usage: run.sh run TICKET [REASON] | accept TICKET | undo TICKET" >&2; exit 2; }
[ $# -ge 2 ] || usage
here=$(cd "$(dirname "$0")" && pwd)
cmd=$1
ticket=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
reason=${3:-}
# Beside the tickets, so each batch of tickets starts from its own baseline.
baseline=$(dirname "$ticket")/baseline.suite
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

# The agent's changes: scope files against the index, plus new files.
diffs() {
  list scope | while IFS= read -r f; do
    if git ls-files --error-unmatch -- "$f" > /dev/null 2>&1; then
      git diff -- "$f"
    elif [ -f "$f" ]; then
      git diff --no-index -- /dev/null "$f" || :
    fi
  done
}

# Adds stdin, if any, to the reasons for rejecting the change.
reject() {
  out=$(cat)
  [ -n "$out" ] || return 0
  echo "$1" >> "$tmp/reasons"
  printf '%s\n' "$out" | sed 's/^/  /' >> "$tmp/reasons"
}

gate() {
  : > "$tmp/reasons"
  skips='\.skip\(|(^|[^A-Za-z_])x(it|describe)\(|pytest\.mark\.(skip|xfail)|\|\| *true|eslint-disable|# *noqa|type: *ignore|@ts-(ignore|expect-error|nocheck)|#\[ignore\]|t\.Skip\(|shellcheck disable'
  diffs | grep '^+[^+]' | grep -E "$skips" | reject "Added lines that skip or silence a check:"
  sh -c "$(field check)" > "$tmp/log" 2>&1 || tail -n 20 "$tmp/log" | reject "The check still fails:"
  if ! sh -c "$(field suite)" > "$tmp/suite" 2>&1; then
    failures "$baseline" > "$tmp/before"
    failures "$tmp/suite" | comm -13 "$tmp/before" - | reject "New failures in the suite:"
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
  claude -p ${sid:+--resume "$sid"} "$prompt" --json-schema "$(cat "$here/reply.schema.json")" \
    --output-format json --allowedTools "$@" > "$tmp/agent"
  jq '.structured_output // (.result | halt_error(1))' "$tmp/agent" > "$tmp/reply"
  jq -r .session_id "$tmp/agent"
}

case $cmd in
run)
  if [ -n "$reason" ]; then
    [ -f "$state" ] || { echo "run.sh: no session for this ticket yet" >&2; exit 2; }
    read -r sid < "$state"
    msg="Your change was rejected: $reason"
  else
    # Everything so far is the author's or an accepted ticket's. Staging it
    # separates it from what this agent changes.
    git add -A
    [ -f "$baseline" ] || sh -c "$(field suite)" > "$baseline" 2>&1 || :
    sid=''
    msg="$(cat "$ticket")

Make the check pass without editing it, and keep the suite green. Fix causes, not symptoms: no special cases, hardcoded values or skipped checks. You can read any file, edit or create only the files in scope, and run only the check, the suite and the allowed commands. If the clean change needs something outside scope, or the check itself looks wrong, stop and say what should change instead of working around it."
  fi
  n=0
  while [ "$n" -lt "$tries" ]; do
    n=$((n + 1))
    sid=$(agent "$sid" "$msg")
    echo "$sid" > "$state"
    # A stop is the agent following the ticket, so don't retry it.
    if [ "$(jq -r .status "$tmp/reply")" = stop ]; then
      echo "STOP on attempt $n"
      jq -r .summary "$tmp/reply"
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
  # Without this, a later ticket could re-break what this one fixed and pass.
  sh -c "$(field suite)" > "$baseline" 2>&1 || :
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
