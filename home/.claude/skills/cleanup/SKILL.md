---
name: cleanup
description: Clean up the current work so a human can review it fast. Runs /simplify and /code-review with fixes, then makes the PR easy to follow. Design calls go to the user.
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. Fix what's clear yourself. Ask the user only about design or direction.

1. Note whether `git status --porcelain` is empty, since step 6 commits only from a clean start. Run the checks the project defines, such as tests and lint, and note which already fail.
2. Run the simplify skill.
3. Run the code-review skill with args `medium`. Never pass `--comment` or `--fix`. Apply each finding with one clear fix that keeps behavior, interfaces and features. Add the rest to Needs you.
4. Run the checks again. Undo any fix that breaks a check that passed at step 1, and any simplify fix that changes behavior or an interface, deletes a feature, or has more than one reasonable answer, and add it to Needs you. Undo a fix by reversing its own edit, never by checking out or restoring a file, which would drop the user's uncommitted work. If you undid any fix, run the checks once more.
5. Read the whole diff against the default branch as a reviewer seeing it cold. If the branch has a PR, rewrite its title and body to say what changed, why, and where to start reading. If the diff mixes unrelated changes or is too big to review in one sitting, add splitting it to Needs you.
6. If the tree was clean at step 1 and any fix remains, commit the fixes as "Review cleanup", and push if the branch has a PR, so it matches the rewritten body.
7. Report:

   ```
   Fixed:
     file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Checks: <what ran, or "none defined">.
   ```

   The user replies by number, and "yes" accepts every recommendation. Apply what they accept, and commit and push it the same way as step 6.
