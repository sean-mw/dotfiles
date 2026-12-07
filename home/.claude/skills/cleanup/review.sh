#!/bin/sh
# Runs a read-only reviewer whose output must match finding.schema.json,
# and prints its findings as JSON.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
claude -p "Run the code-review skill with args medium on this branch's changes against the default branch. Never pass --fix or --comment. Report its findings, plus any bug it missed that you can show, in the required format." \
  --json-schema "$(cat "$here/finding.schema.json")" --output-format json \
  --allowedTools Read Grep Glob Skill Agent "Bash(git diff *)" "Bash(git log *)" "Bash(git show *)" "Bash(git status *)" "Bash(git merge-base *)" |
  jq '.structured_output // (.result | halt_error(1))'
