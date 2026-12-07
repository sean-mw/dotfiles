#!/bin/sh
# Runs a read-only reviewer whose output must match finding.schema.json,
# and prints its findings as JSON.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
out=$(claude -p "Run the code-review skill with args medium on this branch's changes against the default branch. Never pass --fix or --comment. Report its findings, plus any bug it missed that you can show, in the required format." \
  --json-schema "$(cat "$here/finding.schema.json")" --output-format json \
  --allowedTools "Bash(git *)" Read Grep Glob Skill Agent)

if ! printf '%s\n' "$out" | jq -e '.is_error == false and .structured_output != null' > /dev/null; then
  printf '%s\n' "$out" | jq -r '.result // .' >&2
  exit 1
fi
printf '%s\n' "$out" | jq '.structured_output'
