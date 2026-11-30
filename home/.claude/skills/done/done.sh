#!/bin/sh
# Marks this Claude session done: hides it from the agents picker, removes its
# worktree and branch, and closes its Rex tab.
set -eu

: "${CLAUDE_CODE_SESSION_ID:?done.sh: run it from inside a Claude session}"

if top=$(git rev-parse --show-toplevel 2>/dev/null) && case $top in */.claude/worktrees/*) true ;; *) false ;; esac; then
  if [ -n "$(git status --porcelain)" ]; then
    echo "done.sh: uncommitted changes in $top" >&2
    exit 1
  fi
  if [ -n "$(git log --oneline HEAD --not --remotes)" ]; then
    echo "done.sh: commits on $(git branch --show-current) aren't on any remote:" >&2
    git log --oneline HEAD --not --remotes >&2
    exit 1
  fi
  branch=$(git branch --show-current)
  repo=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
  cd "$repo"
  # Claude locks a worktree while its session runs.
  git worktree unlock "$top" 2>/dev/null || true
  git worktree remove "$top"
  # Every commit is on a remote, so nothing is lost.
  [ -z "$branch" ] || git branch -D "$branch"
fi

state=${XDG_STATE_HOME:-$HOME/.local/state}/claude-agents
mkdir -p "$state"
echo "$CLAUDE_CODE_SESSION_ID" >>"$state/done"

if [ -n "${REX_BLOCK:-}" ]; then
  rex window close "$(rex block inspect "$REX_BLOCK" --json | jq -r .block.window_id)"
fi
