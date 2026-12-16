# /cleanup design

The single source of truth for /cleanup. Every design decision updates this file in the same commit as the code.

## 1. Goal and principles

/cleanup finds bugs in a change, proves each with a failing test, fixes the ones worth fixing, and reports the rest, before a human reviews it.

- A fix must cost less complexity than the harm it prevents.
- Fix root causes. A redesign that removes a class of bugs beats point fixes. No one-off patches for odd edge cases.
- Leave the code better than found, without bloating the change with unrelated fixes.
- Tests must earn their keep.
- Convergence comes from deciding what's worth fixing, never from limiting reviewers or passes.

### Proof bar

- **Normal tier.** A test proves a finding only if it shows a user-visible failure in ordinary use: wrong output, lost data, or a command that errors or hangs. It drives real entry points with states real use produces.
- **High tier.** Rarer cases and fabricated states are allowed. Real harm is still required.

### Glossary

- **Design.** A node's contracts plus its glue as running code against fake children, with contract tests passing.
- **Node.** One module in the /build tree. A leaf is built from a ticket. A parent's glue calls its children.
- **Pass.** One review of everything since base, then sort, tickets, fit and per-pass steps.
- **Finding.** A problem review reports. Proven: a failing test shows it. Unproven: no test, design notes included.
- **Sort.** The author's one decision per finding: ticket, fix, drop or escalate.
- **Ticket.** One fix for proven findings that share a cause, made by an agent in its own worktree and gated by their tests and the suite.
- **Fit.** The author's read of a ticket's result: accept, retry, drop or escalate.
- **Known.** known.md, the items already judged (dropped or escalated), which review doesn't raise again without new evidence.
- **Escalate.** Send a finding to the human, who decides it.

## 2. How it works

### One pass

1. **Review.** One reviewer reads everything changed since the run's base and lists problems. A prover writes a failing test for each problem that meets the proof bar, in a new marked `cleanup-N` file. Everything else, design notes included, comes back unproven.
2. **Sort.** The author puts each finding in exactly one group, with one action. ticket: proven findings only. Findings that share a root cause go in one ticket that fixes the cause and gets all their tests. fix: unproven findings only, when the fix is tiny and clearly removes real harm. The author fixes them in the tree, and the driver commits them on a green suite. drop: recorded in known.md. Unproven findings, design notes included, default to drop. escalate: sent to the human.
3. **Ticket.** Each ticket group becomes a ticket, whose commit subject names the fix, not the bug. An agent fixes it in its own worktree, editing only scope files. The gate needs the new test and the whole suite to pass. Up to 3 tries.
4. **Fit.** The author reads the result. Accept cherry-picks a pass onto the branch. Retry reruns the ticket once, with a reason and an optional wider scope. A stopped ticket can retry the same way. Drop records it in known.md. Escalate sends it to the human.
5. **Steps.** Each "each pass" step runs, such as fold, which moves cleanup-N tests into the real test files.

### The review loop

- Each pass reviews everything changed since the run's base, including fixes from earlier passes.
- A fix never starts its own nested /cleanup run. The next pass reviews it.
- Converged means a pass changed nothing: no tickets, no author fixes, no fold. So every change was reviewed by a later pass.
- The pass cap (3) is a safety net. If it stops the run, the report lists the last pass's fixes as "Unreviewed: ... look at it yourself".
- Every fix also passes the gate (its test plus the suite) and the author's fit check.

### Measuring review

One reviewer per pass may miss too much. Two checks tell us.

- **Seeded-bug eval.** A small fixture repo with known bugs, some that matter and some trivial. It runs whenever review's prompts or reviewer count change. It passes if the bugs that matter are fixed and the trivial ones dropped.
- **Escape tracking.** A problem found by the final whole-branch run, or by the human's final review, in code an earlier node run already reviewed, is an escape. Each escape is logged to log.jsonl.

If escapes show up, or the eval misses a bug that matters, add reviewers back.

### Pre-existing issues

Judged against the merge-base with the default branch, not the run's base. They skip proof, so sort can only fix, drop or escalate them. A small fix in a touched file is allowed. Anything bigger is an escalation suggesting a follow-up.

### known.md

- Every drop and every escalation gets an id (K1, K2, ...) and a reason that stands alone. Review gets both, so an escalated finding doesn't come back within a run.
- A reviewer may reopen a known item, dropped or escalated, only with new evidence: more severe than judged, a simpler fix, or a shared root cause with a new finding. The driver adds the item's known.md text to the reopen, so the author sees how it was judged.
- One known.md is shared across a whole /build tree, so later runs don't re-litigate earlier drops.

### Where /cleanup runs

Rule: run /cleanup on any code change before someone relies on it. The exception is changes /cleanup made itself. That is the base case, covered by the next-pass rule.

The caller sets:

- **base.** Review only what changed since this commit.
- **protected paths.** Signed-off contract and glue files that fix tickets may not edit. Findings that need them escalate to the human.

There is no `--focus` flag. The change's content sets the focus.

## 3. Modules

Four deep modules with narrow contracts. The human reviews contracts, glue and test titles, not module internals. Promises are written as doc comments for readers. What decides whether a test is right is the counterexample rule below, never the prose.

### Contracts

```ts
// ── Sandbox ── lib/sandbox.ts
// Promise: the caller's checkout is unchanged afterwards, even if fn throws.
//          Commits made inside the worktree outlive it.
function withWorktree<T>(base: Commit, fn: (dir: Path) => Promise<T>,
                         opts?: { setup?: Command }): Promise<T>
function sh(cmd: Command, cwd: Path): { ok: boolean, out: string }  // out: last 20 lines
function git(cwd: Path, ...args: string[]): string                  // throws GitError
// Runs one agent and returns its answer, shaped by schema.
// deny() blocks a tool call even when settings would allow it.
function ask<S>(schema: S, prompt: string, opts: {
  cwd: Path
  readOnly?: boolean
  deny?: (tool: string, input: unknown) => string | null  // reason, or null to allow
}): Promise<Infer<S> | "timeout">                         // throws AgentError

// ── Ticket ── lib/ticket
type Ticket = {
  title: string      // becomes the commit subject, so it names the fix
  task: string       // what to fix, in prose
  scope: Path[]      // the only files the agent may edit
  deny?: Path[]      // protected paths, never editable even if scope matches
  check: Command     // must pass: the problem is fixed
  suite: Command     // must pass: nothing else broke
  test?: Patch       // failing test, applied before the agent starts
  tier: Tier         // set per node by its owner
  base: Commit
  setup?: Command
}
type TicketResult =
  | { status: "pass", sha: Commit, concerns: string[] }
  | { status: "stop", proposal: string }    // the agent says the ticket is wrong
  | { status: "fail", reasons: string[] }   // 3 tries, gate never passed
// Promise: a pass commit's parent is base. It changes only scope files plus
//          the test's files, keeps the test exactly as given, and check and
//          suite both pass on it alone.
function runTicket(t: Ticket): Promise<TicketResult>  // throws on setup or agent crash
// CLI: run.ts TICKET.md   exit 0 pass, 1 fail, 3 stop, 4 crash

// ── Review ── cleanup/review.ts
type Known = { id: string, text: string }      // already judged, don't repeat
type Problem = {
  file: Path, line?: number
  summary: string
  reopens?: { id: string, evidence: string,   // a Known item, with what's new
             known?: string }                  // its known.md text, added by the driver
}
type Proven   = Problem & { fix: string, check: Command, test: Patch }
type Unproven = Problem & { reason: string, preexisting?: boolean }  // includes design notes
// Promise: each test patch only adds new cleanup-N files, and each check
//          fails on today's HEAD. Problems older than the merge-base are never
//          proven. Only changes since base are reviewed. The caller's checkout
//          is untouched. Appends run stats to log.jsonl.
function review(opts: { tier: Tier, known: Known[], base: Commit }):
  Promise<{ proven: Proven[], unproven: Unproven[] }>  // throws if the reviewer fails

// ── Driver ── cleanup/cleanup.ts (what the author agent sees)
//   cleanup.ts start DIR --suite CMD --base SHA [--protected FILE]
//                        [--tier normal|high] [--passes N]
//   cleanup.ts next DIR           prints the pending Need (safe to repeat)
//   cleanup.ts answer DIR <json>  exit 0 next Need, 1 answer rejected
//   answer checks the json's shape first. A bad one prints what's wrong
//   and saves nothing, so the glue can trust the types.
type AuthorStep = {
  name: string
  when: "start" | "each pass"
  instructions: string
  verify?: (dir: Path) => string | null  // reason to reject, or null
}
const STEPS: AuthorStep[] = [simplify /* start */, fold /* each pass */]
type Need =
  | { kind: "sort",   items: (Proven | Unproven)[], answer: { groups: Group[] } }
  | { kind: "fit",    result: TicketResult, answer: Fit }
  | { kind: "step",   step: AuthorStep, base: Commit }
  | { kind: "done",   report: Report, base: Commit }  // escalates a split if the diff since base is too big or mixed
type Fit = { action: "accept" | "retry" | "drop" | "escalate", reason: string,
             scope?: Path[] }   // retry only: wider scope, deny still applies
// Each item is in exactly one group. ticket takes only proven items, fix only unproven.
type Group = { action: "ticket" | "fix" | "drop" | "escalate", ids: number[], reason: string }
type Report = { converged: boolean, fixed: string[], unreviewed: string[],
                escalations: string[], passes: number, gaps: string[] }
// Promise: every commit on the branch passed the suite. Every problem ends
//          fixed, dropped or escalated, and drops and escalations go to
//          known.md. Every escalation is listed. A crashed ticket escalates. A ticket retries at most once. No accepted commit edits
//          a protected path. converged is true only if the last pass changed
//          nothing and nothing crashed. If the cap stops the run, unreviewed
//          lists the last pass's fixes.
```

### Glue

The driver is the only place the modules meet. Written as one function for reading. The real driver pauses at each `author()` call, saves state to disk, and resumes on `answer`, so a run survives the agent's context being compacted. The review, sort, ticket and fit core is hardcoded glue. Only author steps are a registry.

```ts
async function cleanup(o: { suite: Command, tier: Tier, passes: number,
                            base: Commit, protected: Path[] },
                       author: (need: Need) => Promise<Answer>): Promise<Report> {
  if (!git.clean() || !sh(o.suite).ok) return reject("commit first, suite must pass")
  for (const s of STEPS.filter(s => s.when === "start")) await runStep(s)
  let lastFixes = []
  for (let pass = 1; pass <= o.passes; pass++) {
    const before = git("rev-parse", "HEAD")
    lastFixes = []
    let found
    try { found = await review({ tier: o.tier, known: known.list(), base: o.base }) }
    catch (e) { gaps.push(e); break }          // a crash never counts as converged

    // 1. Sort: each finding gets one action. The author's own fixes commit first.
    const items = [...found.proven, ...found.unproven]
    const { groups } = await author({ kind: "sort", items })
    commitIfChanged(groups.filter(g => g.action === "fix")); mustPass(o.suite)
    for (const g of groups) if (g.action === "drop") known.add(g)
                            else if (g.action === "escalate") escalate(g)  // also known.add

    // 2. Tickets. Findings that share a cause are one ticket:
    //    tests concatenated, checks joined with &&, scopes merged.
    for (const g of groups.filter(g => g.action === "ticket")) {
      const ticket = toTicket(g, items, { base: "HEAD", suite: o.suite,
                                          deny: o.protected, tier: o.tier })
      let result = await runTicket(ticket)       // a crash escalates, and is a gap
      let fit = await author({ kind: "fit", result })
      if (fit.action === "retry") {              // once, for a fail or a stop
        result = await runTicket({ ...ticket, task: ticket.task + fit.reason,
                                   scope: fit.scope ?? ticket.scope })
        fit = await author({ kind: "fit", result })
        if (fit.action === "retry")              // a second retry is not allowed
          fit = { ...fit, action: result.status === "stop" ? "escalate" : "drop" }
      }
      if (fit.action === "accept" && result.status === "pass") {
        git("cherry-pick", result.sha); fixed.push(ticket.title); lastFixes.push(ticket.title)
      } else if (fit.action === "escalate") escalate(fit)  // includes stops that need a protected file
      else known.add(fit)
    }

    // 3. Per-pass steps, such as fold.
    for (const s of STEPS.filter(s => s.when === "each pass")) await runStep(s)

    if (git("rev-parse", "HEAD") === before) return done({ converged: true, pass })
  }
  return done({ converged: false, unreviewed: lastFixes })  // hit the cap or a crash
}

async function runStep(s: AuthorStep) {
  await author({ kind: "step", step: s, base: o.base })
  const why = s.verify?.(dir)
  if (why) return reject(why)                 // the need stays pending
  mustPass(o.suite); commitIfChanged(s.name)
}
```

### Counterexample proofs for tests

A test's strength is judged by the parent's glue tests, not by prose.

- **Too weak:** a fake passes the contract test but makes the parent glue's tests fail.
- **Too strict:** a fake fails the contract test but passes every glue test.
- At the root, end-to-end tests play the glue's role.
- Counterexamples are fakes added as marked cleanup-N files.

### Prompt rules

The proof bar and the worth-fixing rule live in prompts. Tests check only their mechanical backstops: patches add only marked files, every finding lands in exactly one group, and the gate needs check and suite green on the commit alone. The rules themselves are proven by trial runs.

## 4. The tree model and /build

/build owns this model. It's recorded here because /cleanup depends on it.

- **Design top-down.** A node's design is its contracts plus its glue as real running code against fake children, with contract tests passing.
- **Sign-off depth** defaults to the root only, deeper on request. The /design page carries the decisions and links the skeleton commit.
- **Only leaves become tickets.** Build bottom-up: leaves implement contracts, fakes are swapped for real parts, and glue tests become integration tests.
- **Fakes** live in test-only paths. Contract tests run against both the fake and the real module, which keeps fakes honest. A fake no test uses is deleted, and /cleanup flags it.
- **protected.txt** is written once at sign-off with the signed-off files. It's the single source. /build passes it to every /cleanup and uses it as a deny list in every ticket's scope.
- **A node can't edit its own contract,** because its parent owns it. It must STOP with a proposal. A leaf that splits at build time becomes a designer for its children (unprotected, agent-owned), and the same rule protects the contracts it sets.
- **STOP proposals** that reverse an approved decision go to the human.
- **/cleanup runs at every handoff:** design (before the human reads it), leaf build (before the parent integrates), and integration (after fakes are swapped). Each run's base is the commit before that step.
- **A final /cleanup on the whole branch at the root** runs before the human's final review, to catch cross-node problems. Its base is the branch's merge-base. The shared known.md keeps it cheap, since earlier drops are not raised again without new evidence. Problems it finds in code a node run already reviewed are logged as escapes.
- **Ticket fields.** `tier` stays, set per node by its owner. There is no `verify: tests|review` field.

## 5. Decisions log

1. Prove every finding with a failing test. Prose findings can't be checked.
2. Normal tier needs user-visible harm in ordinary use. Fabricated states produced fixes nobody needed.
3. A fix must cost less complexity than its harm. This is what makes runs converge.
4. Prefer one ticket for findings that share a root cause over point fixes. One redesign removes a class of bugs.
5. Unproven findings default to drop at sort. Unproven claims are the weakest evidence.
6. Pre-existing issues are judged against the merge-base and never become tickets. They aren't the branch's to fix.
7. Drops and escalations get ids in known.md and reopen only with new evidence. Stops repeat findings without hiding real ones.
8. One known.md per /build tree. Later runs, including the final root run, stay cheap.
9. One reviewer per pass, with no merging of repeats. Convergence comes from the worth-fixing rule, not reviewer count, and runs see small changes. Unproven so far: the seeded-bug eval and escape tracking decide whether to add reviewers back.
10. Each pass reviews everything since base, fixes included (option D). Fixes are new code and can have bugs.
11. No nested /cleanup per fix. It would review fixes of fixes forever.
12. The pass cap (3) is a safety net, and a capped run lists unreviewed fixes. The human knows exactly what to read.
13. Each ticket runs in a fresh worktree, removed when it ends. The caller's checkout is never touched.
14. Four modules: Sandbox, Ticket, Review, Driver. The human reads contracts and glue, not internals.
15. Author steps are a registry, with simplify and fold as entries. New steps don't need new need kinds.
16. No general pipeline. The review, sort, ticket and fit core is clearer as hardcoded glue.
17. Test strength is judged by counterexample fakes against the parent's glue tests. Prose can't decide it.
18. The caller sets base. /cleanup can then run at every handoff on just that step's change.
19. The caller passes protected paths, and findings needing them escalate. Signed-off contracts stay signed off.
20. No --focus flag. The change's content already sets the focus.
21. Run /cleanup on any change before someone relies on it, except its own fixes. One rule covers every handoff.
22. A final /cleanup on the whole branch at the root. Per-node runs can't see cross-node problems.
23. Keep simplify as a step. It catches quality issues review doesn't hunt for.
24. Design notes merge into unproven. Review returns only proven and unproven, and the author sorts notes like any other claim.
25. Fit keeps one retry, with a reason and an optional wider scope, for fails and stops alike. A wrong scope is common and cheap to fix, and one retry keeps runs bounded.
26. No escalation cap. The report shows every escalation. Hiding escalations hides work the human must do.
27. Keep log.jsonl stats. Escape tracking and cost comparisons need them.
28. Keep pre-existing routing. Cutting it would reverse decision 6.
29. Keep high tier. Cutting it would reverse decision 2's split.
30. A seeded-bug eval guards review's prompts and reviewer count. It shows whether bugs that matter get fixed and trivial ones dropped.
31. Escapes are logged to log.jsonl. A problem found later in already-reviewed code is direct evidence that review missed it.
32. The driver pauses by journal replay. state.json records every result the glue got from git, sh, review, runTicket and the author, and each CLI call replays the glue from the top. The glue stays straight-line code, at the cost of having to stay deterministic.
33. The driver's git and sh always run at the repo root. Handling a run started in a subdirectory added paths to get wrong and bought nothing.
34. Plan and triage merge into one sort step. Every finding, proven or not, gets one action from one list, and the author sees them together. Shared-cause tickets stay, because root-cause fixes matter most. Fix stays for unproven findings only, since a proven one has a test that a ticket gates on.
35. A ticket's commit subject names the fix, not the bug. A one-finding ticket takes the first sentence of its fix, and a shared-cause ticket the first sentence of its reason.
36. Escalated findings go to review as known. Without it, each pass raised them again and the report listed them several times.
37. A crashed ticket escalates as well as being a gap. Its finding still needs an end, and the human is the only one left to decide it.
38. An answer's shape is checked where it enters the driver, against zod schemas in contracts.ts that the answer types derive from. The glue then trusts types and checks only meaning, such as every id in one group.
39. Simplify and the final size check read the diff since base, not since the default branch. A run at one handoff then judges only that handoff's change.

## 6. Considered and rejected

- **Claude Code dynamic workflows.** No mid-run input and no direct shell, so they can't host the driver. Maybe later for review's fan-out.
- **LangGraph and Mastra.** Borrow the interrupt idea, but don't add the dependency.
- **Temporal, Inngest and Restate.** They need a server.
- **Borrowing the workflow meta/args format for steps.** AuthorStep is smaller.
- **Nested review of each fix.** The next pass reviews it instead.
- **Fewer reviewers or passes as the convergence mechanism.** It hides bugs instead of deciding them.

## 7. Open questions

**The module refactor plan.** Approval pending. To be done tree-style as the first trial: skeleton first, /cleanup on it, human review, then leaf tickets.

| # | Step |
|---|------|
| 0 | Apply decisions 9 and 24 to 26 |
| 1 | Extract Sandbox and use it everywhere |
| 2 | Ticket as a typed API, thin CLI for /build |
| 3 | Review returns patches as text and owns the cleanup-N marker |
| 4 | Driver calls modules in process, stub scripts go |
| 5 | Write contracts.ts and prompts.ts |
| 6 | Retitle tests as contract clauses, swap 4 internal tests for 6 missing ones |
| 7 | Base: review only what changed since a given commit |
| 8 | Protected paths, with findings that need them escalated |
| 9 | Counterexample proofs for tests, with fakes |
| 10 | Author steps registry: simplify and fold as entries, one generic step need |

## 8. Status

### Built today

- `home/.claude/skills/cleanup/cleanup.ts`: driver CLI with start, next and answer. State lives in DIR/state.json. Needs are simplify, plan, triage, fit, fold and done. Flags are --suite, --tier, --passes, --setup, --base and --no-simplify.
- `home/.claude/skills/cleanup/review.ts`: several reviewers (--reviewers) run the code-review skill, then one prover writes cleanup-N tests and merges repeats with a raised count. Returns findings, unproven and design notes. Appends stats to log.jsonl.
- `home/.claude/lib/ticket/run.ts`: ticket runner CLI in a fresh worktree per run, with a 3-try gate and exit codes 0 pass, 1 fail, 3 stop, 4 crash.
- `--base REF` on cleanup.ts start and review.ts reviews only changes since REF, resolved to a commit at start. Without it, base is the merge-base with the default branch. Pre-existing is always judged against the merge-base, and pre-existing items skip proof and go to triage.
- known.md with K ids and reopens with evidence, kept per run DIR.
- Fit has accept, retry, drop and escalate. A second retry drops a fix and escalates a stop.
- Escalation cap of 5 in the report.
- Convergence: HEAD unchanged after a pass and no gaps. Pass cap 3 by default.
- Tests: `test/ticket.ts`, `test/review.ts`, `test/cleanup.ts`. Modules talk through child processes found by env vars, so tests use stub scripts.

### Skeleton, not yet wired

- `contracts.ts`, `prompts.ts`, `steps.ts` (the STEPS registry) and `driver.ts` (the glue plus journal replay), with fakes in `test/fakes/`, contract tests in `test/contracts.ts` and glue tests in `test/driver.ts`. cleanup.ts and review.ts don't use them yet.
- Where it differs from section 3, pending review: review takes a `log` path. Report has `known`. The fit need carries its ticket. AuthorStep gets `needed`, and `verify` takes git instead of a dir, so replay sees every repo read. `unreviewed` lists every commit since the last finished review, which also covers a review crash.

### Planned, not built

- The module split: lib/sandbox.ts, typed runTicket, in-process calls, contracts.ts and prompts.ts.
- Protected paths and the ticket deny list.
- The "Unreviewed" list in a capped run's report.
- The steps registry and the generic step need.
- Counterexample fakes for contract tests.
- A known.md shared across a /build tree.
- Decisions 9 and 24 to 26: one reviewer with no merging, design notes in unproven, fit retry with a reason and optional scope, no escalation cap.
- The seeded-bug eval and escape tracking.
- /build itself and the tree model, owned by the agent-pipeline-design session.
