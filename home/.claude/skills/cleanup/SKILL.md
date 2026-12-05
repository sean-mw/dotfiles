---
name: cleanup
description: Clean up the current work so a human can review it fast. Runs /simplify and /code-review with fixes, then makes the PR easy to follow. Design calls go to the user.
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. Fix what's clear yourself. Ask the user only about design or direction.

1. Note whether `git status --porcelain` is empty, since step 6 commits only from a clean start.
2. Run the simplify skill and let it apply its fixes.
3. Run the code-review skill with args `medium --fix`. Never pass `--comment`.
4. Undo any fix from steps 2 and 3 that changes behavior or an interface, deletes a feature, or has more than one reasonable answer, and make it a call for the user. Run the checks the project defines, such as tests and lint. Revert any fix that breaks one and make it a call.
5. Read the whole diff against the default branch as a reviewer seeing it cold. If the branch has a PR, rewrite its title and body to say what changed, why, and where to start reading. If the diff mixes unrelated changes or is too big to review in one sitting, make splitting it a call.
6. If the tree was clean at step 1, commit the fixes as "Review cleanup". Don't push.
7. Report:

   ```
   Fixed:
     file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Checks: <what ran, or "none defined">.
   ```

   The user replies by number, and "yes" accepts every recommendation. Apply what they accept.
