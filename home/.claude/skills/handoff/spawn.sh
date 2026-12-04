#!/bin/sh
set -eu

[ $# -eq 2 ] || [ $# -eq 3 ] || { echo "usage: spawn.sh SLUG main|stack|none [/skill] < brief" >&2; exit 2; }
slug=$1
base=$2
skill=${3:-}
brief=$(cat)
[ -n "$brief" ] || { echo "spawn.sh: empty brief on stdin" >&2; exit 2; }

dir=$(git rev-parse --show-toplevel 2>/dev/null || pwd)

case $base in
  main) set -- -w "$slug" ;;
  stack) set -- -w "$slug" --settings '{"worktree":{"baseRef":"head"}}' ;;
  none) set -- ;;
  *) echo "spawn.sh: base must be main, stack or none" >&2; exit 2 ;;
esac

case $skill in
  '' | /*) ;;
  *) echo "spawn.sh: skill must start with /" >&2; exit 2 ;;
esac

brief="$brief

## Ground rules
Build freely. Commit, push your branch, open draft PRs and publish artifacts as
you see fit. Don't merge, mark a PR ready for review, or publish anything else
without the user."

# Point at the source, so the new agent can check what the brief leaves out.
for transcript in "$HOME"/.claude/projects/*/"${CLAUDE_CODE_SESSION_ID:-none}".jsonl; do
  [ -f "$transcript" ] && brief="$brief

The session that handed this off is at $transcript. Read it if you need more."
done

exec rex window new "$slug" -c "$dir" --focus=false -- claude -n "$slug" "$@" "${skill:+$skill }$brief"
