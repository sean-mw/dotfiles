---
name: cleanup
description: Clean up the current work so a human can review it fast.
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. You are the author and own fit and intent. Every change, yours or an agent's, must fit the codebase cleanly, so never add tech debt to make a check pass. Prefer fixing a cause to patching a symptom, and one redesign that removes a class of issues to several point fixes. A change that alters behavior, an interface or a feature, or that has more than one reasonable answer, goes to Needs you.

Keep tickets in a new scratchpad directory for this run.

1. **Start.** If `git status --porcelain` isn't empty, stop and ask the user to commit first. Find the project's suite: one command that runs its tests and lint, from CLAUDE.md, package scripts or a Makefile.
2. **Judgment pass, once.** Run the simplify skill. If the branch changed prose files, spawn a general-purpose agent with `~/.claude/skills/cleanup/writing.md` and those files. Read the resulting diff against the goal and intent, and undo any change that doesn't fit or loses meaning.
3. **Find.** Run `~/.claude/skills/cleanup/review.sh`. It prints findings as JSON that `finding.schema.json` describes. If it fails, report the review as a gap.
4. **Sort.** Drop findings you can show are wrong. Group the rest by `cause`, and fix a group that points at a design flaw yourself, or add it to Needs you if it's large. Apply findings with no `check` that fit, and add the rest to Needs you. For a finding with a `test`, confirm the test encodes the intended behavior, write it, and confirm its check fails.
5. **Tickets.** For each finding with a `check`, write a ticket from `~/.claude/skills/ticket/template.md`, scoped to the files the change may touch, and run `~/.claude/skills/ticket/run.sh <ticket>`:
   - PASS: read the diff and any concerns. If it doesn't fit, add your reason to the ticket's task and run it again. Weigh concerns like findings with no check.
   - STOP: judge its proposal. Change the ticket and run it again, or add it to Needs you.
   - FAIL: add it to Needs you.
   - To drop a change after PASS, run `run.sh undo <ticket>`.
6. **PR.** Read the whole diff against the default branch as a reviewer seeing it cold. Draft a PR title and body that say what changed, why, and where to start reading. If the diff mixes unrelated changes or is too big to review in one sitting, add splitting it to Needs you.
7. **Commit.** If any change remains, commit it as "Review cleanup". If the branch has a PR, push, then set its title and body to the draft. Never force-push. Report a rejected push.
8. **Report.**

   ```
   Fixed:
     [ticket] file:line  what changed
     [judgment] file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Dropped: N shown wrong. Suite: <command, or "none found">.
   ```

   Name any gap. The user replies by number, and "yes" accepts every recommendation. Apply what they accept, run the suite, then repeat steps 6 and 7.
