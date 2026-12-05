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
  head=$(git rev-parse -q --verify HEAD) || :
  # Built from HEAD, not copied, so skip-worktree flags can't hide edits.
  rm -f "$index"
  GIT_INDEX_FILE=$index git read-tree "${head:---empty}"
  GIT_INDEX_FILE=$index git add -A
  tree=$(GIT_INDEX_FILE=$index git write-tree)
  snapshot=$(git commit-tree "$tree" ${head:+-p "$head"} -m "review snapshot")
fi

if [ $# -gt 0 ]; then
  files=$(find "$@" -type f -not -path '*/.git/*' 2>/dev/null || :)
  diff=$(printf '%s\n' "$files" | while IFS= read -r f; do
    if [ -n "$f" ] && { [ ! -s "$f" ] || grep -Iq '' "$f"; }; then
      echo "--- $f"
      cat "$f"
    fi
  done)
else
  [ -n "$snapshot" ] || { echo "collect.sh: not in a git repo, pass the paths to review" >&2; exit 2; }
  if [ -z "$head" ]; then
    base=$(git hash-object -t tree /dev/null)
  else
    for ref in origin/HEAD origin/main origin/master main master HEAD; do
      git rev-parse -q --verify "$ref^{commit}" >/dev/null && break
    done
    [ "$ref" = HEAD ] && echo "collect.sh: no default branch found, reviewing uncommitted changes only" >&2
    # Basing on origin's default branch keeps unpushed commits in scope, even on main.
    base=$(git merge-base "$snapshot" "$ref" 2>/dev/null) || { echo "collect.sh: no merge base with $ref" >&2; exit 2; }
  fi
  diff=$(git --no-pager diff --no-color -M "$base" "$snapshot")
  files=$(git -c core.quotePath=false diff --name-only -M "$base" "$snapshot")
fi

[ -n "$diff" ] || { echo "collect.sh: nothing to review" >&2; exit 1; }

code=
printf '%s\n' "$files" | grep -qviE '\.(md|mdx|txt|html)$' && code=1

[ -n "$snapshot" ] && echo "== snapshot $snapshot"

echo "== lenses"
# A repo lens replaces the global lens of the same name.
for dir in "$here/lenses" ${root:+"$root/.claude/cleanup/lenses"}; do
  ls "$dir"/*.md 2>/dev/null || :
done | awk -F/ '{ path[$NF] = $0 } END { for (n in path) print path[n] }' | sort |
while read -r lens; do
  applies=$(sed -n 's/^applies: *//p' "$lens" | head -n 1)
  [ "$applies" = code ] && [ -z "$code" ] && continue
  echo "$lens"
done

echo "== diff"
printf '%s\n' "$diff"
