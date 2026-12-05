#!/bin/sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(git rev-parse --show-toplevel 2>/dev/null || true)
index=$(mktemp)
trap 'rm -f "$index"' EXIT

snapshot=
if [ -n "$root" ]; then
  # A commit of the tree as it is, untracked files included, that reviewers
  # check out in their own worktrees. A temp index leaves the user's alone.
  cp "$(git rev-parse --git-path index)" "$index" 2>/dev/null || rm -f "$index"
  GIT_INDEX_FILE=$index git add -A
  tree=$(GIT_INDEX_FILE=$index git write-tree)
  if head=$(git rev-parse -q --verify HEAD); then
    snapshot=$(git commit-tree "$tree" -p "$head" -m "review snapshot")
  else
    snapshot=$(git commit-tree "$tree" -m "review snapshot")
  fi
fi

if [ $# -gt 0 ]; then
  diff=$(for f in "$@"; do
    if [ -f "$f" ] && grep -Iq '' "$f"; then
      echo "--- $f"
      cat "$f"
    fi
  done)
  files=$(printf '%s\n' "$@")
else
  [ -n "$snapshot" ] || { echo "collect.sh: not in a git repo, pass the paths to review" >&2; exit 2; }
  for ref in origin/HEAD origin/main origin/master main master HEAD; do
    git rev-parse -q --verify "$ref^{commit}" >/dev/null && break
  done
  # Basing on origin's default branch keeps unpushed commits in scope, even on main.
  base=$(git merge-base "$snapshot" "$ref" 2>/dev/null) || { echo "collect.sh: no merge base with $ref" >&2; exit 2; }
  diff=$(git --no-pager diff --no-color -M "$base" "$snapshot")
  files=$(git -c core.quotePath=false diff --name-only -M "$base" "$snapshot")
fi

[ -n "$diff" ] || { echo "collect.sh: nothing to review" >&2; exit 1; }

code=
printf '%s\n' "$files" | grep -qviE '\.(md|mdx|txt|html)$|^$' && code=1

[ -n "$snapshot" ] && echo "== snapshot $snapshot"

echo "== lenses"
# A repo lens replaces the global lens of the same name.
for dir in "$here/lenses" "$root/.claude/cleanup/lenses"; do
  [ -d "$dir" ] && ls "$dir"/*.md 2>/dev/null
done | awk -F/ '{ path[$NF] = $0 } END { for (n in path) print path[n] }' | sort |
while read -r lens; do
  applies=$(sed -n 's/^applies: *//p' "$lens" | head -n 1)
  [ "$applies" = code ] && [ -z "$code" ] && continue
  echo "$lens"
done

echo "== diff"
printf '%s\n' "$diff"
