---
name: cleanup
description: Clean up the current work so a human can review it fast.
argument-hint: "[normal|high] [max passes]"
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. `bun ~/.claude/skills/cleanup/cli.ts` owns the loop and its state, and asks you for one judgment at a time.

1. Find the project's suite: one command that runs its tests and lint, from CLAUDE.md, package scripts or a Makefile. Make a new scratchpad directory for this run.
2. Run `cli.ts start <dir> --suite <cmd> [--tier normal|high] [--passes N]`, from the arguments (tier `normal` and 3 passes by default). Add `--setup <cmd>` if a fresh worktree needs one, such as `bun install`, and `--base <ref>` to review only what changed since that commit. Add `--protected <file>` to list files no fix may edit, and `--known <file>` to pass an earlier run's known.md. If it says the tree isn't clean or the suite fails, ask the user, or if no user is in the loop, report it as a gap and stop.
3. Each command prints a need with its instructions and answer_schema. Follow the instructions, then run `cli.ts answer <dir> '<json>'` (or `@file`), which prints the next need. If cli.ts rejects an answer, fix what it says and answer again. If you lose track, run `cli.ts next <dir>`.
4. When the need is `done`, write the report it describes and end the run, without pushing or waiting for a reply. The user answers later by number, and "yes" accepts every recommendation. Apply what they accept, run the suite, commit, then start a new run in a new directory with `--known <dir>/known.md`.
