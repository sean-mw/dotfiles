#!/bin/sh
# Prints the review scope for /review: the lens files that apply, then the
# diff. With paths, the scope is those files instead of the branch diff.
set -eu

lens_dirs="$(dirname "$0")/lenses"
root=$(git rev-parse --show-toplevel 2>/dev/null || true)
[ -n "$root" ] && lens_dirs="$lens_dirs $root/.claude/review/lenses"

is_text() { [ ! -s "$1" ] || grep -Iq . "$1"; }

if [ $# -gt 0 ]; then
  files=$(printf '%s\n' "$@")
else
  [ -n "$root" ] || { echo "collect.sh: not in a git repo, pass paths" >&2; exit 2; }
  cd "$root"
  for ref in "$(git symbolic-ref -q --short refs/remotes/origin/HEAD || true)" main master; do
    [ -n "$ref" ] && git rev-parse -q --verify "$ref^{commit}" >/dev/null && break
    ref=
  done
  # With a remote base, unpushed commits on the default branch are in scope.
  base=$(git merge-base HEAD "${ref:-HEAD}")
  files=$( { git diff --name-only -M --diff-filter=d "$base"; git ls-files --others --exclude-standard; } | sort -u)
fi

[ -n "$files" ] || { echo "collect.sh: nothing to review" >&2; exit 1; }

code=
printf '%s\n' "$files" | grep -qvE '\.(md|mdx|txt|html)$' && code=1

echo "== lenses"
# A repo lens replaces the global lens of the same name.
for dir in $lens_dirs; do
  [ -d "$dir" ] && ls "$dir"/*.md 2>/dev/null
done | awk -F/ '{ path[$NF] = $0 } END { for (n in path) print path[n] }' | sort |
while read -r lens; do
  applies=$(sed -n 's/^applies: *//p' "$lens" | head -n 1)
  [ "$applies" = code ] && [ -z "$code" ] && continue
  echo "$lens"
done

echo "== diff"
if [ $# -gt 0 ]; then
  printf '%s\n' "$files" | while read -r f; do
    [ -f "$f" ] && is_text "$f" || continue
    echo "--- $f"
    cat "$f"
  done
else
  git --no-pager diff --no-color -M --diff-filter=d "$base"
  git ls-files --others --exclude-standard | while read -r f; do
    is_text "$f" || continue
    git --no-pager diff --no-color --no-index /dev/null "$f" || true
  done
fi
