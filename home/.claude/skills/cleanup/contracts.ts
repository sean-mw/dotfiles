// The four modules' contracts. Promises are for readers. What a promise means is
// decided by its contract test in test/contracts.ts, and a test's strength by
// counterexample fakes (COUNTEREXAMPLE in prompts.ts), never by this prose.
import { z } from "zod@4.6.7";

export type Path = string;
export type Commit = string;
export type Command = string;
export type Patch = string;
export type Tier = "normal" | "high";

// ── Sandbox ── lib/sandbox.ts. Every call runs in the caller's checkout, the process cwd, unless given a cwd.
export class GitError extends Error {}
export type Sandbox = {
  /** The caller's checkout is unchanged afterwards, even if fn throws. Commits made inside the worktree outlive it. */
  withWorktree<T>(base: Commit, fn: (dir: Path) => Promise<T>, opts?: { setup?: Command }): Promise<T>;
  /** out is the last 20 lines of stdout and stderr. */
  sh(cmd: Command, cwd: Path): { ok: boolean; out: string };
  /** Throws GitError on a non-zero exit. */
  git(cwd: Path, ...args: string[]): string;
  /** Runs one agent and returns its answer, shaped by schema. deny blocks a tool call even when settings would allow it. Throws AgentError. */
  ask<S extends z.ZodType>(schema: S, prompt: string, opts: {
    cwd: Path;
    readOnly?: boolean;
    deny?: (tool: string, input: unknown) => string | null; // reason, or null to allow
  }): Promise<z.infer<S> | "timeout">;
};

// ── Ticket ── lib/ticket
// One fix for proven findings that share a cause, made by an agent in a fresh worktree and gated by their tests and the suite.
export type Ticket = {
  title: string; // becomes the commit subject, so it names the fix
  task: string;
  scope: Path[]; // the only files the agent may edit
  deny?: Path[]; // protected paths, never editable even if scope matches
  check: Command; // must pass: the problem is fixed
  suite: Command; // must pass: nothing else broke
  test?: Patch; // the failing test, applied before the agent starts
  tier: Tier;
  base: Commit;
  setup?: Command;
};
export type TicketResult =
  | { status: "pass"; sha: Commit; concerns: string[] }
  | { status: "stop"; proposal: string } // the agent says the ticket is wrong
  | { status: "fail"; reasons: string[] }; // 3 tries, the gate never passed
/** A pass commit's parent is base. It changes only scope files outside deny, plus the test's files, keeps the test exactly as given, and check and suite both pass on it alone. Throws on a setup or agent crash. */
export type RunTicket = (t: Ticket) => Promise<TicketResult>;

// ── Review ── cleanup/review.ts
export const MARKED = /[._-]cleanup[-_]\d/; // a test file review added, until fold moves it
export type Known = { id: string; text: string }; // a dropped or escalated item, already judged: review raises it again only with new evidence
export type Problem = {
  file: Path;
  line?: number;
  summary: string;
  reopens?: { id: string; evidence: string; known?: string }; // a Known item, with what's new. The driver fills known with its text.
};
export type Proven = Problem & { fix: string; check: Command; test: Patch }; // a failing test shows it
export type Unproven = Problem & { reason: string; preexisting?: boolean }; // no test, design notes included
// One reviewer, with no merging of repeats: convergence comes from the worth-fixing rule, not reviewer count.
// Add reviewers back only if a seeded-bug eval or escapes logged to log show misses.
/** Each test patch only adds new MARKED files, and each check fails on today's HEAD. Problems older than the merge-base with the default branch are never proven, since they aren't the branch's to fix. Only changes since base are reviewed. The caller's checkout is untouched. Appends run stats to log. Throws if the reviewer fails. */
export type Review = (opts: { tier: Tier; known: Known[]; base: Commit; log: Path }) => Promise<{ proven: Proven[]; unproven: Unproven[] }>;

// ── Driver ── cleanup/driver.ts (what the author agent sees)
export type Git = (...args: string[]) => string; // at the repo root
export type AuthorStep = {
  name: string; // also the commit subject
  when: "start" | "each pass";
  instructions: string;
  needed?: (git: Git) => boolean; // skip the step when false
  verify?: (git: Git) => string | null; // reason to reject, or null
};
/** f is one of paths, or inside one of them. */
export const under = (f: Path, paths: Path[] = []) => paths.some((p) => f === p || f.startsWith(`${p.replace(/\/$/, "")}/`));
// The shape each answer must have. driver.ts checks it where an answer enters, so the glue can trust the types.
export const ANSWER = {
  // Sort: the author's one action per finding. ticket: proven findings with one cause, fixed in one ticket.
  // fix: unproven findings the author fixes in the tree. escalate: the human decides. ids index the sort's items.
  sort: z.object({ groups: z.array(z.object({
    action: z.enum(["ticket", "fix", "drop", "escalate"]),
    ids: z.array(z.number().int().nonnegative()),
    reason: z.string().describe("One line. fix: file:line  what changed, since it becomes the commit message. drop: why the harm doesn't justify a fix."),
  })) }),
  // Fit: the author's read of a ticket's result.
  fit: z.object({
    action: z.enum(["accept", "retry", "drop", "escalate"]),
    reason: z.string().describe("One line."),
    scope: z.array(z.string()).optional().describe("On retry, the rerun's scope, if the right fix needs files outside the ticket's. Protected paths stay denied."),
  }),
  step: z.object({}),
};
export type Group = z.infer<typeof ANSWER.sort>["groups"][number];
export type Fit = z.infer<typeof ANSWER.fit>;
export type Report = {
  converged: boolean;
  fixed: string[];
  unreviewed: string[]; // commits no later pass reviewed: "look at it yourself"
  escalations: string[];
  known: Known[]; // every drop and escalation, for known.md
  passes: number;
  gaps: string[];
};
export type Need =
  | { kind: "sort"; items: (Proven | Unproven)[] }
  | { kind: "fit"; ticket: Ticket; result: TicketResult }
  | { kind: "step"; step: AuthorStep; base: Commit } // base: what simplify reads the diff from
  | { kind: "done"; report: Report; base: Commit }; // base: what the size check reads the diff from
export type Answer<N extends Need> = { sort: { groups: Group[] }; fit: Fit; step: {}; done: never }[N["kind"]];
export type Options = {
  suite: Command;
  tier: Tier;
  passes: number; // a safety net, not how runs converge: that is deciding what's worth fixing
  base: Commit;
  protected: Path[]; // signed-off files no fix may edit
  log: Path; // review's log.jsonl, for escape tracking and cost comparisons
  setup?: Command;
};
export type Deps = {
  git: Git;
  sh: (cmd: Command) => { ok: boolean; out: string }; // at the repo root
  review: Review;
  runTicket: RunTicket;
  author: <N extends Need>(need: N) => Promise<Answer<N>>;
};
/** Every commit cleanup makes passed the suite. Every problem ends fixed, dropped or escalated. Every escalation is listed, and drops and escalations are known. A crashed ticket is escalated. A ticket retries at most once. No commit cleanup makes edits a protected path. converged is true only if the last pass changed nothing and nothing crashed. unreviewed lists every commit cleanup made that no later review saw. A bad answer throws Rejected before any change, so its need stays pending. */
export type Cleanup = (o: Options, d: Deps) => Promise<Report>;
