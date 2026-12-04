---
name: handoff
description: Hand a task off to a fresh Claude agent in a new Rex tab, with a brief that carries the context it needs.
disable-model-invocation: true
---

Hand off the task the user describes to a new agent, so it stays out of this session's context.

1. **Slug.** Name the task in 2 to 4 kebab-case words, e.g. `fix-login-redirect`. It becomes the tab, session and worktree name.

2. **Base.** Pick one:
   - `none`: the task won't change files in the repo (research, questions, a review). No worktree.
   - `main`: coding work that stands on its own. Worktree from origin's default branch.
   - `stack`: coding work that builds on the current branch. Worktree from the current HEAD. Uncommitted changes don't carry over, so ask the user to commit first if the task needs them.

   If it's unclear which applies, ask the user.

3. **Skill.** If the user's request starts with a slash command, e.g. `/handoff /design add dark mode`, the new session runs that command with the brief as its arguments. Pass it through as written and don't run it in this session. Don't add one yourself.

4. **Brief.** The new agent knows nothing of this conversation. Write what you already know. Don't research beyond what's needed to point at the right places. The new agent does the digging. Leave out sections with nothing in them.

   ```
   # <task in one line>

   Handed off from another session. Its author may have gotten things wrong or
   left things out, so confirm claims in the code before relying on them, and
   tell the user if you'd take a different approach.

   ## Goal
   What done looks like, from the user's point of view.

   ## Context
   Why this came up, what we know, and what the user has said they want.

   ## Tried
   What was already attempted and what happened.

   ## Pointers
   Files, functions, links and commands that matter.

   ## Open
   Questions still unsettled. Ask the user about these.
   ```

5. **Spawn.** Run from the current directory, with the brief on stdin. The script adds the ground rules and a pointer to this session's transcript.

   ```sh
   ~/.claude/skills/handoff/spawn.sh <slug> <base> [/skill] <<'BRIEF'
   <brief>
   BRIEF
   ```

6. **Report** in one line: the slug, base and skill if any, e.g. "Spawned `fix-login-redirect` (worktree off main, /design)." Then return to what you were doing.
