---
name: handoff
description: Hand a task off to a fresh Claude agent in a new Rex tab, with a brief that carries the context it needs.
disable-model-invocation: true
---

Hand off the task the user describes to a new agent. Don't start the task yourself. The point is to keep your context and theirs free of it.

1. **Slug.** Name the task in 2 to 4 kebab-case words, e.g. `fix-login-redirect`. It becomes the tab, session and worktree name.

2. **Base.** Pick one:
   - `none`: the task won't change files in the repo (research, questions, a review). No worktree.
   - `main`: coding work that stands on its own. Worktree from origin's default branch.
   - `stack`: coding work that builds on the current branch. Worktree from the current HEAD. Uncommitted changes don't carry over, so ask the user to commit first if the task needs them.

   If it's unclear which applies, ask the user.

3. **Brief.** The new agent knows nothing of this conversation. Write what you already know. Don't research beyond what's needed to point at the right places. The new agent does the digging. Leave out sections with nothing in them.

   ```
   # <task in one line>

   Handed off from another session. The user is reading along.

   ## Goal
   What done looks like, from the user's point of view.

   ## Context
   Why this came up and what we already know.

   ## Pointers
   Files, functions, links and commands that matter.

   ## Decided
   Choices the user already made. Don't reopen these.

   ## Open
   Questions still unsettled. Ask the user before deciding these.

   ## Finish
   Commit on your branch. Don't push or open a PR. End with: what you did, what needs the user, what you didn't verify.
   ```

   For a `none` task, replace Finish with what to report back.

4. **Spawn.** Run from the current directory, with the brief on stdin:

   ```sh
   ~/.claude/skills/handoff/spawn.sh <slug> <base> <<'BRIEF'
   <brief>
   BRIEF
   ```

5. **Report** in one line: the slug and base, e.g. "Spawned `fix-login-redirect` (worktree off main)." Then return to what you were doing.
