---
name: cleanup
description: Clean up the current work so a human can review it fast.
argument-hint: "[normal|high] [max passes]"
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. You are the author and own fit and intent. Every change, yours or an agent's, must fit the codebase cleanly, so never add tech debt to make a check pass. Prefer fixing a cause to patching a symptom, and one redesign that removes a class of issues to several point fixes. A change that alters behavior, an interface or a feature, or that has more than one reasonable answer, is an escalation.

The arguments are a tier, `normal` (the default) or `high`, and a pass cap, 3 by default. Keep tickets in a new scratchpad directory for this run.

1. **Start.** If `git status --porcelain` isn't empty, ask the user to commit first, or if no user is in the loop (e.g. under /build), report it as a gap and stop. Find the project's suite: one command that runs its tests and lint, from CLAUDE.md, package scripts or a Makefile. If it fails, ask the user, or if no user is in the loop, report it as a gap and stop. Cleanup expects working code.
2. **Judgment pass, once.** Run the simplify skill. If the branch changed prose files, spawn a general-purpose agent with `~/.claude/skills/cleanup/writing.md` and those files. Read the resulting diff against the goal and intent, and undo any change that doesn't fit or loses meaning. Commit what's left as "Review cleanup".
3. **Review.** Run `~/.claude/skills/cleanup/review.ts <scratchpad dir> --tier <tier>`, adding `--setup <cmd>` if a fresh worktree needs one, such as `bun install`. It reviews the whole branch at HEAD in its own worktree and prints JSON: `findings` proven by a failing test saved as a patch in each one's `test` field, `unproven` findings, `design` feedback with evidence, and `stats`. If it fails, report the review as a gap.
4. **Triage.** Read each `test` patch. If it encodes current rather than intended behavior, treat its finding as unproven. For each unproven finding, fix it yourself if it's cheap and fits, drop it if it doesn't matter, or escalate it if it could cause data loss, a security hole or wrong results and you can't judge it. Act on design feedback yourself or escalate it. Commit your fixes.
5. **Tickets.** For each proven finding, write a ticket from `~/.claude/lib/ticket/template.md` with its check and test, scoped to the files the change may touch, with `base: HEAD`. Run `~/.claude/lib/ticket/run.ts --worktree <dir> <ticket>`, leaving out `--worktree <dir>` the first time. It works in its own worktree and prints its path as `<dir>` for the next run. It never touches your checkout. A fix ticket gets no review of its own, only your read for fit.
   - PASS: run `git cherry-pick <sha>`, then read the diff and any concerns. If it doesn't fit, revert that commit, add your reason to the ticket's task and run it again. Triage concerns like unproven findings.
   - STOP: judge its proposal. Change the ticket and run it again, or escalate it.
   - FAIL: escalate it, naming its patch.
   - A crash (exit 4): report it as a gap.
   - When the tickets are done, run `run.ts --clean <dir>`.
6. **Fold.** The review put each ticket's test in its own file, with `cleanup-N` in its name. Move each one into the test file where it belongs, in that file's style and up to the codebase's standards as if you wrote it (naming, shared setup, no overlap with existing tests), and delete the marked file. Run the suite, and commit as "Review cleanup".
7. **Repeat.** Before each pass, record HEAD, and write every escalated and dropped finding so far to `known.md` in the scratchpad directory, one line each, so the review leaves them out. Run steps 3 to 6 again until a pass leaves HEAD where it started, up to the pass cap.
8. **Size.** Read the whole diff against the default branch. If it mixes unrelated changes or is too big to review in one sitting, escalate splitting it.
9. **Report.** Don't push. Shipping is the caller's job. Put at most 5 escalations in Needs you, the ones that matter most. The rest stay in `known.md`, and each pass's counts are in `log.jsonl`.

   ```
   Fixed:
     [ticket] file:line  what changed
     [judgment] file:line  what changed
   Needs you:
   1. file:line  the problem. (a) ..., recommended. (b) ...
   Dropped: N. Unlisted escalations: N, in <known.md path>. Passes: N. Suite: <command, or "none found">.
   ```

   Name any gap, including hitting the pass cap. End the run at the report, without waiting for a reply. Whenever answers arrive, in this session or later in review, they come by number, and "yes" accepts every recommendation. Apply what they accept, run the suite, commit, then continue from step 3.
