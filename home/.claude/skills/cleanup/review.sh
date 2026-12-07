#!/bin/sh
# Runs a sandboxed reviewer that may write and run tests, and prints its
# findings as JSON matching finding.schema.json. Its test edits are saved to
# DIR/tests.patch and taken back out of the tree. A finding whose check passes
# on the current code is disproved and dropped.
set -eu
[ $# -eq 2 ] || { echo "usage: review.sh SUITE DIR" >&2; exit 2; }
suite=$1
dir=$2
here=$(cd "$(dirname "$0")" && pwd)
cd "$(git rev-parse --show-toplevel)"
mkdir -p "$dir"
# Staging separates the reviewer's edits from everything before it.
git add -A
settings='{"sandbox":{"enabled":true,"failIfUnavailable":true,"autoAllowBashIfSandboxed":true,"allowUnsandboxedCommands":false}}'
claude -p "Run the code-review skill with args medium on this branch's changes against the default branch. Never pass --fix or --comment. For each finding a test can show, add a failing test to the project's existing tests, in their file and style, so the suite ($suite) runs it. Run it and confirm it fails because of the defect, not for another reason. Never change non-test code. Report the findings, plus any bug it missed that you can show the same way, in the required format." \
  --json-schema "$(cat "$here/finding.schema.json")" --output-format json --settings "$settings" \
  --allowedTools Read Grep Glob Skill Agent "Edit(./**)" Bash > "$dir/review.json" || :
{
  git diff
  git ls-files --others --exclude-standard | while IFS= read -r f; do
    git diff --no-index -- /dev/null "$f" || :
  done
} > "$dir/tests.patch"
jq -c '.structured_output // (.result | halt_error(1)) | .findings[]' "$dir/review.json" |
  while IFS= read -r f; do
    c=$(printf '%s' "$f" | jq -r '.check // empty')
    if [ -n "$c" ] && sh -c "$c" > /dev/null 2>&1; then
      echo "Disproved, its check passes: $(printf '%s' "$f" | jq -r .summary)" >&2
    else
      printf '%s\n' "$f"
    fi
  done > "$dir/findings"
git restore --worktree .
git ls-files --others --exclude-standard -z | xargs -0 rm -f
jq -s '{findings: .}' "$dir/findings"
