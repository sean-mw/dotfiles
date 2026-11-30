---
name: done
description: Close out a finished agent. Removes its worktree if it has one, hides it from the agents picker and closes its tab.
disable-model-invocation: true
---

Run:

```sh
~/.claude/skills/done/done.sh
```

It refuses if the worktree has uncommitted changes or commits that aren't on a remote. If so, tell the user what's left and ask whether to commit and push it, or discard it.
