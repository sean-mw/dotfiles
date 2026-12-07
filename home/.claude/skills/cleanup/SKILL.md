---
name: cleanup
description: Clean up the current work so a human can review it fast. Fixes a check can prove go to fixer agents as tickets. You judge the rest for fit and intent, and design calls go to the user.
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. You are the author and own fit and intent. Every change, yours or an agent's, must fit the codebase cleanly, so never add tech debt to make a check pass. Prefer fixing a cause to patching a symptom, and one redesign that removes a class of issues to several point fixes. A change that alters behavior, an interface or a feature, or that has more than one reasonable answer, goes to Needs you.

Keep tickets and other scratch files in the scratchpad.

1. **Baseline.** If `git status --porcelain` isn't empty, stop and ask the user to commit first. Find the project's checks in CLAUDE.md, package scripts or a Makefile. Run them and save their output as the baseline. With no checks, every finding is judgment.
2. **Judgment pass, once.** Run the simplify skill. If the branch changed prose files, spawn a general-purpose agent with `~/.claude/skills/cleanup/writing.md` and those files. Read the resulting diff against the goal and intent, and undo any change that doesn't fit or loses meaning.
3. **Find.** Run `~/.claude/skills/cleanup/review.sh`. It runs the code-review skill in a separate read-only session and prints its findings as JSON that `finding.schema.json` describes. The schema is enforced as the session writes. If the script fails, report the review as a gap.
4. **Sort.** Drop findings you can show are wrong. Group the rest by `cause`. Fix a group that points at a design flaw yourself, as one redesign, or add it to Needs you if it's large. Apply judgment findings that fit, and add the rest to Needs you. For a provable finding, check that its test encodes the intended behavior, write it, and confirm its check fails.
5. **Fix.** Take each tool or provable finding in turn:
   - Write a ticket from `~/.claude/skills/ticket/template.md`. Its scope lists only the files the fix may change. Use single commands for the check and suite.
   - Run `~/.claude/skills/ticket/run.sh run <ticket>`. It runs an agent that can edit only the files in scope, gates the result, and retries with the reasons, up to 3 attempts.
   - On PASS, read the diff and any concerns it prints. If it fits, run `run.sh accept <ticket>`. If it doesn't, run `run.sh run <ticket> "<your reason>"`. Weigh each concern like a judgment finding.
   - On STOP, the agent made no change, because the clean fix needs something outside scope or the check looks wrong. Judge its proposal: change the ticket and run it again, or add it to Needs you.
   - On FAIL, run `run.sh undo <ticket>` and add the finding to Needs you.
6. **PR.** Read the whole diff against the default branch as a reviewer seeing it cold. Draft a PR title and body that say what changed, why, and where to start reading. If the diff mixes unrelated changes or is too big to review in one sitting, add splitting it to Needs you.
7. **Commit.** If any change remains, commit it as "Review cleanup". If the branch has a PR, push, then set its title and body to the draft. Never force-push. Report a rejected push.
8. **Report.**

   ```
   Fixed:
     [ticket] file:line  what changed
     [judgment] file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Dropped: N shown wrong. Gate rejections: N. Checks: <what ran, or "none defined">.
   ```

   Name any gap. The user replies by number, and "yes" accepts every recommendation. Apply what they accept, run the checks, then repeat steps 6 and 7.
