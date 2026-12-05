#!/bin/sh
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(git rev-parse --show-toplevel 2>/dev/null || true)

if [ $# -gt 0 ]; then
  diff=$(for f in "$@"; do
    if [ -f "$f" ] && grep -Iq '' "$f"; then
      echo "--- $f"
      cat "$f"
    fi
  done)
  files=$(printf '%s\n' "$@")
else
  [ -n "$root" ] || { echo "collect.sh: not in a git repo, pass the paths to review" >&2; exit 2; }
  cd "$root"
  for ref in "$(git symbolic-ref -q --short refs/remotes/origin/HEAD || true)" origin/main origin/master main master; do
    [ -n "$ref" ] && git rev-parse -q --verify "$ref^{commit}" >/dev/null && break
    ref=
  done
  # Basing on origin's default branch keeps unpushed commits in scope, even on main.
  base=$(git merge-base HEAD "${ref:-HEAD}" 2>/dev/null) || { echo "collect.sh: no merge base with ${ref:-HEAD}" >&2; exit 2; }
  untracked=$(git -c core.quotePath=false ls-files --others --exclude-standard)
  diff=$(
    git --no-pager diff --no-color -M "$base"
    printf '%s\n' "$untracked" | while IFS= read -r f; do
      # Exit 1 only means the files differ.
      if [ -n "$f" ]; then git --no-pager diff --no-color --no-index /dev/null "$f" || [ $? -eq 1 ]; fi
    done
  )
  files=$(git -c core.quotePath=false diff --name-only -M "$base"; printf '%s\n' "$untracked")
fi

[ -n "$diff" ] || { echo "collect.sh: nothing to review" >&2; exit 1; }

if [ -n "$root" ]; then
  # A commit of the tree as it is, untracked files included, that reviewers
  # check out in their own worktrees. A temp index leaves the user's alone.
  index=$(mktemp)
  cp "$(git rev-parse --git-path index)" "$index" 2>/dev/null || true
  GIT_INDEX_FILE=$index git add -A
  snapshot=$(git commit-tree "$(GIT_INDEX_FILE=$index git write-tree)" -p HEAD -m "review snapshot")
  rm -f "$index"
  echo "== snapshot $snapshot"
fi

code=
printf '%s\n' "$files" | grep -qviE '\.(md|mdx|txt|html)$|^$' && code=1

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
