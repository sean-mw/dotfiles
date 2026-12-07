#!/bin/sh
# Runs an agent on a ticket and holds it to the ticket. The agent can read
# anything but edit only the files in scope and run only the ticket's
# commands, so it can't touch the check or commit. Each attempt is a fresh
# agent, and the ticket's runs: list links to every attempt's transcript.
# See template.md.
set -eu

usage() { echo "usage: run.sh TICKET | run.sh undo TICKET" >&2; exit 2; }
case $# in
1) cmd=run t=$1 ;;
2) [ "$1" = undo ] || usage; cmd=undo t=$2 ;;
*) usage ;;
esac
here=$(cd "$(dirname "$0")" && pwd)
ticket=$(cd "$(dirname "$t")" && pwd)/$(basename "$t")
cd "$(git rev-parse --show-toplevel)"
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

# Puts the scope files back as they were before the ticket.
revert() {
  list scope | while IFS= read -r f; do
    if git ls-files --error-unmatch -- "$f" > /dev/null 2>&1; then
      git restore --worktree -- "$f"
    else
      rm -f "$f"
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
    failures "$tmp/baseline" > "$tmp/before"
    failures "$tmp/suite" | comm -13 "$tmp/before" - | reject "New failures in the suite:"
  fi
  [ ! -s "$tmp/reasons" ]
}

# Runs a fresh agent on prompt $1, saves its reply in $tmp/reply, and
# prints its session id.
agent() {
  prompt=$1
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
  claude -p "$prompt" --json-schema "$(cat "$here/reply.schema.json")" \
    --output-format json --allowedTools "$@" > "$tmp/agent"
  jq '.structured_output // (.result | halt_error(1))' "$tmp/agent" > "$tmp/reply"
  jq -r .session_id "$tmp/agent"
}

# Renders session $1's transcript beside the ticket, adds the gate's reasons,
# and links it in the ticket's runs: list as outcome $2.
record() {
  file=${ticket%.md}.run-$(($(list runs | wc -l) + 1)).md
  : > "$file"
  for src in "$HOME"/.claude/projects/*/"$1".jsonl; do
    [ -f "$src" ] && uvx -q claude-code-log@1.8.0 "$src" --depth tool --format md --compact --no-cache -o "$file" > /dev/null 2>&1
  done
  [ -s "$file" ] || echo "Transcript for session $1 not found." > "$file"
  if [ -s "$tmp/reasons" ]; then
    printf '\n## Rejected by the gate\n\n' >> "$file"
    cat "$tmp/reasons" >> "$file"
  fi
  grep -q '^runs:' "$ticket" || echo "runs:" >> "$ticket"
  echo "  - $file ($2)" >> "$ticket"
}

case $cmd in
run)
  # A rerun starts from before the ticket, never on top of a rejected change.
  [ -z "$(list runs)" ] || revert
  # Everything so far is the author's or an accepted ticket's. Staging it
  # separates it from what the agent changes.
  git add -A
  sh -c "$(field suite)" > "$tmp/baseline" 2>&1 || :
  rules="Make the check pass without editing it, and keep the suite green. Fix causes, not symptoms: no special cases, hardcoded values or skipped checks. You can read any file, edit or create only the files in scope, and run only the check, the suite and the allowed commands. If the clean change needs something outside scope, or the check itself looks wrong, stop and say what should change instead of working around it. runs: links earlier attempts' transcripts. Read them before repeating an approach."
  n=0
  while [ "$n" -lt "$tries" ]; do
    n=$((n + 1))
    : > "$tmp/reasons"
    sid=$(agent "$(cat "$ticket")

$rules")
    # A stop is the agent following the ticket, so don't retry it.
    if [ "$(jq -r .status "$tmp/reply")" = stop ]; then
      record "$sid" stop
      revert
      echo "STOP on attempt $n"
      jq -r .summary "$tmp/reply"
      exit 3
    fi
    if gate; then
      record "$sid" pass
      echo "PASS on attempt $n"
      jq -r '.summary, ((.concerns // [])[] | "Concern: " + .)' "$tmp/reply"
      diffs
      exit 0
    fi
    record "$sid" rejected
    revert
  done
  echo "FAIL after $tries attempts. The scope files are back as they were."
  cat "$tmp/reasons"
  exit 1
  ;;
undo)
  revert
  ;;
esac
