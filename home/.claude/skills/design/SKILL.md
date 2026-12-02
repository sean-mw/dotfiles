---
name: design
description: Align with the user on what to build and how, then publish a short design as an artifact for their approval. Use before building any change that isn't trivial, since a short design is often easier to read than a diff. Skip it for trivial changes or when the user says to just do it.
---

Agree with the user on the approach before building. Work from the conversation, not arguments.

Scale to the task. A small change gets a design of a few lines and skips Shape, Prototype and Attack.

1. **Research.** Finding facts is your job, never the user's. Look for what already solves the problem, in this order: the codebase's own pieces, dependencies already installed, established libraries and tools. Write something new only for a reason you can state. For anything bigger than a small change, keep your context clean: run subagents in parallel, one on the codebase and one on prior art, each returning a short summary.

2. **Shape.** Sketch two different approaches. For a big or contested task, have 2 or 3 subagents each propose one without seeing the others, and keep the best two. An approach the user already proposed is a candidate too, judged the same way. Don't ask them for one. Prefer reuse, then the approach where each piece of state has one owner and callers need to know least. For code others will call, start from how a caller uses it.

3. **Prototype.** Settle any question an experiment can answer with a throwaway prototype in the scratchpad, and decide from what you saw. Only preference and product calls go to the user.

4. **Grill.** If the goal is unclear, run `~/.claude/skills/grill-me/SKILL.md` on what to build: the goal, constraints and what done looks like. Leave how to build it to the design.

5. **Write** the design as Markdown in the scratchpad, in a file named for the task, since the name becomes the artifact's title. Use these sections:
   - **Goal:** the problem and outcome in your words, 1 to 3 lines.
   - **Approach:** how a caller uses it, then modules, interfaces and who owns which state. Close with the runner-up in one line.
   - **Decisions:** numbered, each worded so "yes" accepts your recommendation, with a one-clause reason.
   - **How we'll know it works** (optional): testable success criteria, checked by tests, invariants or types written before building, at the highest and fewest seams. TLA+ only for concurrency or protocol designs. Lean, Dafny or Verus only for a critical pure core.
   - **Not doing** (optional): non-goals and ideas for later, one line each with why.
   - **Sources** (optional): links to research, earlier artifacts and transcripts.

   Add a `mermaid` diagram where it shows the structure or flow faster than prose. Lay it out top to bottom with about eight nodes at most, since a wide diagram gets shrunk to fit the page. Keep it tight:
   - It holds only the plan to execute. Research, discussion history and rejected ideas stay out, except the runner-up approach in one line.
   - Every line changes what gets built or how it's checked.
   - Anything you inferred rather than heard becomes a decision with your recommendation.
   - A small task fits one screen. A big one stays under about a page. If it won't, propose splitting the task instead.
   - Revisions rewrite the page. Never append.

6. **Attack.** Give one or two fresh subagents only the goal and the design, not the discussion, and have them try to break it: a missed requirement, a case where it fails, something existing it should reuse, or a simpler approach. Keep only findings backed by evidence, such as a prototype run, a code reference or a library that already does the job. Fix what's clear. Turn judgment calls into decisions.

7. **Publish** the `.md` file with the Artifact tool, then open it for the user. In chat, post the link and the decisions as one line each, numbered as on the page, so the user can answer without switching windows. Then stop and wait.

8. **Revise.** The user replies by number, and "yes" accepts every recommendation. When they say to see their comments, read and answer them with ArtifactComments. When they suggest another approach, compare it with the current one on the same criteria, prototyping if an experiment can settle it, and recommend one. Republish the same file so the artifact updates in place. Repeat until they approve.

9. **Build** in this session once approved. The design is a starting point, not a contract. When building turns up a better approach, change course rather than patching around the old one: republish the design with what changed and why, and ask before going further. Note small deviations in the PR.
