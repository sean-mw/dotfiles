---
name: cleanup
description: Clean up the current work so a human can review it fast.
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. You are the author and own fit and intent. Every change, yours or an agent's, must fit the codebase cleanly, so never add tech debt to make a check pass. Prefer fixing a cause to patching a symptom, and one redesign that removes a class of issues to several point fixes. A change that alters behavior, an interface or a feature, or that has more than one reasonable answer, goes to Needs you.

Keep tickets in a new scratchpad directory for this run.

1. **Start.** If `git status --porcelain` isn't empty, stop and ask the user to commit first. Find the project's suite: one command that runs its tests and lint, from CLAUDE.md, package scripts or a Makefile. If it fails, stop and report it. Cleanup expects working code.
2. **Judgment pass, once.** Run the simplify skill. If the branch changed prose files, spawn a general-purpose agent with `~/.claude/skills/cleanup/writing.md` and those files. Read the resulting diff against the goal and intent, and undo any change that doesn't fit or loses meaning.
3. **Find.** Run `~/.claude/skills/cleanup/review.ts <scratchpad dir> <suite>`, leaving out the suite if there is none. It prints findings as JSON, described in its `Finding` schema, drops findings its own tests disprove, and saves each finding's new failing test as a patch named in its `test` field. If it fails, report the review as a gap.
4. **Sort.** Drop findings you can show are wrong. Group findings that share a root cause, and fix a group that points at a design flaw yourself, or add it to Needs you if it's large. Read each `test` patch. If it encodes current rather than intended behavior, drop the test and treat its finding as one with no `test`. Apply findings with no `test` that fit, and add the rest to Needs you.
5. **Tickets.** Commit any pending changes first, since tickets build on commits. For each finding with a `test`, write a ticket from `~/.claude/lib/ticket/template.md` with its check and test, scoped to the files the change may touch, with `base: HEAD`. Run `~/.claude/lib/ticket/run.ts --worktree <dir> <ticket>`, leaving out `--worktree <dir>` the first time. It works in its own worktree and prints its path as `<dir>` for the next run. It never touches your checkout.
   - PASS: run `git cherry-pick <sha>`, then read the diff and any concerns. If it doesn't fit, revert that commit, add your reason to the ticket's task and run it again. Weigh concerns like findings with no `test`.
   - STOP: judge its proposal. Change the ticket and run it again, or add it to Needs you.
   - FAIL: add it to Needs you, naming its patch.
   - A crash (exit 4): report it as a gap.
   - To drop a change after PASS, revert its commit.
   - When the tickets are done, run `run.ts --clean <dir>`.
6. **Fold.** The review put each ticket's test in its own file, with `cleanup-N` in its name. Move each one into the test file where it belongs, in that file's style and up to the codebase's standards as if you wrote it (naming, shared setup, no overlap with existing tests), and delete the marked file. Run the suite.
7. **Repeat.** At the start of each pass, record `git add -A && git write-tree`. Run steps 3 to 6 again until a pass ends with the same tree hash, at most 3 passes in all. Before each pass, write every Needs you and dropped finding so far to `known.md` in the scratchpad directory, one line each, so the review leaves them out.
8. **Size.** Read the whole diff against the default branch. If it mixes unrelated changes or is too big to review in one sitting, add splitting it to Needs you.
9. **Commit.** If `git ls-files -co --exclude-standard | grep -E '[._-]cleanup[-_][0-9]'` prints anything, fold those files first. If any change remains, commit it as "Review cleanup". Don't push. Shipping is the caller's job.
10. **Report.**

   ```
   Fixed:
     [ticket] file:line  what changed
     [judgment] file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Dropped: N shown wrong or disproved. Passes: N. Suite: <command, or "none found">.
   ```

   Name any gap, including hitting the pass cap. End the run at the report, without waiting for a reply. Whenever answers arrive, in this session or later in review, they come by number, and "yes" accepts every recommendation. Apply what they accept, run the suite, then continue from step 3.
