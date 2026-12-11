---
name: cleanup
description: Clean up the current work so a human can review it fast.
argument-hint: "[normal|high] [max passes]"
disable-model-invocation: true
---

Clean up the current work so a human reviewer can follow it fast. `~/.claude/skills/cleanup/cleanup.ts` owns the loop and its state, and asks you for one judgment at a time.

1. Find the project's suite: one command that runs its tests and lint, from CLAUDE.md, package scripts or a Makefile. Make a new scratchpad directory for this run.
2. Run `cleanup.ts start <dir> --suite <cmd> [--tier normal|high] [--passes N]`, from the arguments (tier `normal` and 3 passes by default). Add `--setup <cmd>` if a fresh worktree needs one, such as `bun install`, and `--base <ref>` to review only what changed since that commit. If it says the tree isn't clean or the suite fails, ask the user, or if no user is in the loop (e.g. under /build), report it as a gap and stop.
3. Run `cleanup.ts next <dir>`. It prints a need with its items, instructions and answer_schema. Follow the instructions, then run `cleanup.ts answer <dir> '<json>'` (or `@file`), which prints the next need. If cleanup.ts rejects an answer, fix what it says and answer again. If you lose track, run `next` again.
4. When the need is `done`, write the report it describes and end the run, without pushing or waiting for a reply. The user answers later by number, and "yes" accepts every recommendation. Apply what they accept, run the suite, commit, then start a new run in a new directory with `--no-simplify`, so the judgment pass runs only once.
