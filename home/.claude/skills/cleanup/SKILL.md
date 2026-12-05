---
name: cleanup
description: Clean up the current work so a human can review it fast. Runs /simplify and /code-review with fixes, then makes the PR easy to follow. Design calls go to the user.
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. Fix what's clear yourself. Ask the user only about design or direction.

1. If `git status --porcelain` isn't empty, stop and ask the user to commit first. Run the checks the project defines, such as tests and lint, and note which already fail.
2. Run the simplify skill.
3. Run the code-review skill with args `medium`. Never pass `--comment` or `--fix`. Drop findings you can show are wrong. Apply each finding whose fix is safe, and add the rest to Needs you. A fix is safe if it keeps behavior, interfaces and features, and has one reasonable answer.
4. Run the checks again. Undo any fix that breaks a check that passed at step 1, and any simplify fix that isn't safe, and add it to Needs you. Undo a fix by reversing its own edit. If you undid any fix, run the checks once more. If a check that passed at step 1 still fails, add it to Needs you and skip step 6. If code-review returned an important finding, repeat steps 2 to 4, at most 3 passes in all. If you hit the cap, say so in the report and whether the later findings came from your own fixes.
5. Read the whole diff against the default branch as a reviewer seeing it cold. If the branch has a PR, rewrite its title and body to say what changed, why, and where to start reading. If the diff mixes unrelated changes or is too big to review in one sitting, add splitting it to Needs you.
6. If any fix remains, commit the fixes as "Review cleanup", and push if the branch has a PR. Never force-push. Report a rejected push.
7. Report:

   ```
   Fixed:
     file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Dropped: N findings shown wrong. Checks: <what ran, or "none defined">.
   ```

   The user replies by number, and "yes" accepts every recommendation. Apply what they accept, then repeat steps 4 to 6.
