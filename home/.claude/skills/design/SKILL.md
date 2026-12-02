---
name: design
description: Align with the user on what to build and how, then publish a short HTML design as an artifact for their approval. Use before building any change that isn't trivial, such as a new feature, module or API, a change across several files, anything with more than one reasonable approach or unclear requirements, and whenever the user asks for a design or plan. Small changes still get a few-line design, since it's easier to read than a diff. Skip it for typos, renames, config tweaks, or when the user says to just do it.
---

Agree with the user on the approach before building. Take the task from the conversation, and from arguments if any were given.

Scale to the task. A small change gets a design of a few lines and skips Shape, Prototype and Attack.

1. **Research.** Finding facts is your job, never the user's. Look for what already solves the problem, in this order: the codebase's own pieces, dependencies already installed, established libraries and tools. Write something new only for a reason you can state. For anything bigger than a small change, keep your context clean with subagents in parallel: one on the codebase, and one on prior art when an outside library or tool could plausibly do the job. Each returns a short summary.

2. **Grill.** If the goal is still unclear, read `~/.claude/skills/grill-me/SKILL.md` and follow it on what to build: the goal, constraints and what done looks like. Leave how to build it to the design.

3. **Shape.** Sketch two different approaches. For a big or contested task, have 2 or 3 subagents each propose one without seeing the others, and keep the best two. An approach the user already proposed is a candidate too, judged the same way. Don't ask them for one. Prefer reuse, then the approach where each piece of state has one owner and callers need to know least. For code others will call, start from how a caller uses it.

4. **Prototype.** Settle any question that would change the design and that an experiment can answer with a throwaway prototype in the scratchpad, and decide from what you saw. Only preference and product calls go to the user.

5. **Write** the design as an HTML page in the scratchpad, following the `artifact-design` skill. Give it a `<title>` naming the task. Use these sections:
   - **Goal:** the problem and outcome in your words, 1 to 3 lines.
   - **Approach:** how a caller uses it, then modules, interfaces and who owns which state. No code beyond a short usage example. Add an inline SVG diagram (per the `artifact-diagramming` skill) where it shows structure or flow faster than prose. If Shape produced a runner-up, close with it in one line saying why it lost.
   - **Decisions:** numbered, each worded so "yes" accepts your recommendation, with a one-clause reason.
   - **How we'll know it works** (optional): testable success criteria, checked by tests, invariants or types written before building, at the highest and fewest seams. TLA+ only for concurrency or protocol designs. Lean, Dafny or Verus only for a critical pure core.
   - **Not doing** (optional): non-goals and ideas for later, one line each with why.
   - **Sources** (optional): links to research, earlier artifacts and transcripts.

   Keep the whole page tight:
   - It holds only the plan to execute. Research, discussion history and rejected ideas stay out, except the runner-up.
   - Every line changes what gets built or how it's checked.
   - Anything the user didn't tell you directly, including claims in a handoff brief, becomes a decision with your recommendation.
   - A small task fits one screen. A big one stays under about a page. If it won't, propose splitting the task instead.
   - Revisions rewrite the page. Never append.

6. **Attack.** Give one or two fresh subagents only the goal and the design, not the discussion, and have them try to break it: a missed requirement, a case where it fails, something existing it should reuse, or a simpler approach. Keep only findings backed by evidence, such as a prototype run, a code reference or a library that already does the job. Fix what's clear. Turn judgment calls into decisions.

7. **Publish** the page with the Artifact tool as a plain HTML page, not a Docs or other typed artifact, then open it for the user. In chat, post the link and the decisions as one line each, numbered as on the page, so the user can answer without switching windows. Then stop and wait, even in a handed-off session: ground rules that allow building aren't approval of this design.

8. **Revise.** The user replies by number, and "yes" accepts every recommendation. When they say to see their comments, read them with ArtifactComments and answer in chat. Reply in a thread only if they sent it to Claude. When they suggest another approach, compare it with the current one on the same criteria, prototyping if an experiment can settle it, and recommend one. Republish the same file so the artifact updates in place. Repeat until they approve.

9. **Build** in this session once approved. The design is a starting point, not a contract. When building turns up a better approach, change course rather than patching around the old one: republish the design with what changed and why, and ask before going further. Report small deviations when you finish, and in the PR if there is one.
