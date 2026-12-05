---
name: cleanup
description: Clean up the current work before a human reviews it. Parallel reviewers find issues, one per lens, each in its own worktree. A verifier confirms them, clear fixes are applied in a loop, and design calls go to the user.
disable-model-invocation: true
---

Clean up the current work so it's ready for a human. Apply clear fixes yourself. Ask the user only about design or direction.

1. **Collect.** Note whether `git status --porcelain` is empty, since step 4 commits only from a clean start. Then run:

   ```sh
   ~/.claude/skills/cleanup/collect.sh
   ```

   It commits the tree, untracked files included, as a snapshot on no branch and prints its hash, then the lens files that apply, then the diff. If there's nothing to review and this conversation edited files, run it again with those paths. If there's still nothing, say so and stop.

2. **Review.** Spawn one general-purpose agent per lens, all in one message, each with `isolation: "worktree"`. Outside a git repo there's no snapshot, so drop the isolation and the brief's first paragraph, and tell reviewers not to edit. Give each this brief, filled in:

   ```
   First run: ~/.claude/skills/cleanup/prep.sh <snapshot> <repo root>
   That puts your worktree at the exact state under review, dependencies
   included. Edit, run and test freely there. Never touch <repo root>.

   You're reviewing a change with fresh eyes.
   Goal: <what the change is for, from the conversation>
   Constraints: <decisions and rules the user set>
   Lens: <the lens file's body>
   Diff: <collect.sh's diff section>

   Assume something is wrong and look for it. Report only issues in the
   diff that you're sure are real. Skip pre-existing issues, what a linter
   or compiler would catch, and nitpicks no rule backs. One root cause is
   one finding.

   Report each finding as:
   N. file:line | high, medium or low | the problem | the exact fix | why
   When the fix is a judgment call, give options (a), (b) and say which you
   recommend. If you find nothing, say "nothing". Also report your
   worktree path.
   ```

   Beyond the goal and constraints, don't tell reviewers what you did or why it's right. A reviewer that fails or returns nothing usable is a gap, not a pass.

3. **Verify.** Spawn one general-purpose agent with `isolation: "worktree"` and the same first paragraph. Give it all findings, the diff, and the calls for the user already raised in earlier rounds. It checks each finding against the code, runs whatever proves or disproves one, and returns only the findings that hold, minus any that repeat a raised call. Then remove each worktree this round created, using the path its agent reports. Its branch is `worktree-` plus the path's last component. Run `git worktree remove --force <path>` and `git branch -D <branch>` as separate plain commands, since settings allow only those forms.

4. **Apply.** You're the only one who edits the user's tree. Apply each verified finding that has one clear fix and keeps the change's intent. A fix that has options, changes behavior or an interface, deletes a feature, or edits many files becomes a call for the user. Then run the checks the project defines, such as tests and lint, found in CLAUDE.md, package scripts or a Makefile. Revert any fix that breaks a check and make it a call. If the tree was clean when /cleanup started, commit the fixes as "Review cleanup". Don't push.

5. **Loop.** If this round verified any findings and fewer than 3 rounds have run, go back to step 1.

6. **Report.**

   ```
   Applied N fixes over R rounds:
     [lens] file:line  what changed
   Needs you:
   1. [lens] file:line  the problem. (a) ..., recommended. (b) ...
   No findings: <lenses>. Verifier dropped N. Checks: <what ran, or "none defined, fixes unverified">.
   ```

   Order calls by severity. Fold low-severity ones into one line. If the loop hit the 3-round cap, add "Hit the 3-round cap. The lenses may need tuning." Name any gaps.

7. **Answers.** The user replies by number, and "yes" accepts every recommendation. Apply what they accept as in step 4, then run one final round of steps 1 to 4 and report again.
