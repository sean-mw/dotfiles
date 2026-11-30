#!/bin/sh
set -eu

: "${CLAUDE_CODE_SESSION_ID:?done.sh: run it from inside a Claude session}"

top=$(git rev-parse --show-toplevel 2>/dev/null) || :
case $top in */.claude/worktrees/*)
  [ -z "$(git status --porcelain)" ] || { echo "done.sh: uncommitted changes in $top" >&2; exit 1; }
  [ -z "$(git log --oneline HEAD --not --remotes)" ] || { echo "done.sh: commits that aren't on any remote" >&2; exit 1; }
  branch=$(git branch --show-current)
  cd "${top%/.claude/worktrees/*}"
  # -ff because Claude locks the worktree while its session runs.
  git worktree remove -ff "$top"
  # Every commit is on a remote, so nothing is lost.
  [ -z "$branch" ] || git branch -D "$branch"
esac

mkdir -p ~/.local/state/claude-agents
echo "$CLAUDE_CODE_SESSION_ID" >>~/.local/state/claude-agents/done

[ -z "${REX_BLOCK:-}" ] || rex window close "$(rex whoami --json | jq -r .window_id)"
