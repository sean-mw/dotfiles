---
name: done
description: Mark this agent's task done. Removes its worktree, hides it from the agents picker and closes its tab.
disable-model-invocation: true
---

The user is done with this session. Wrap it up:

1. If there's anything the user should know before it goes (a follow-up you noticed, something you didn't verify), say it in a few lines now. The tab closes at the end.

2. Run:

   ```sh
   ~/.claude/skills/done/done.sh
   ```

   It refuses if this worktree has uncommitted changes or commits that aren't on a remote. If so, tell the user what's left and ask whether to commit and push it, or discard it. Don't decide for them.
