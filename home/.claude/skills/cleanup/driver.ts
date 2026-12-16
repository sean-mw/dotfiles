// The driver's glue: the only place the modules meet. A pass is one review of
// everything since base, then sort, tickets, fit and the per-pass steps.
import { z } from "zod@4.6.7";
import { STALE, type Tier } from "./prompts.ts";
import type { Known, Problem, Proven, Review, Unproven } from "./review.ts";
import { STEPS } from "./steps.ts";
import type { RunTicket, Ticket, TicketResult } from "./ticket.ts";

export type Git = (...args: string[]) => string; // at the repo root
export type AuthorStep = {
  name: string; // also the commit subject
  when: "start" | "each pass";
  instructions: string;
  needed?: (git: Git) => boolean;
  verify?: (git: Git) => string | null; // reason to reject, or null
};
export const under = (f: string, paths: string[] = []) => paths.some((p) => f === p || f.startsWith(`${p.replace(/\/$/, "")}/`));
// The shape each answer must have, checked where it enters, so the glue can trust the types.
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
  | { kind: "step"; step: AuthorStep; base: string } // base: what simplify reads the diff from
  | { kind: "done"; report: Report; base: string }; // base: what the size check reads the diff from
export type Answer<N extends Need> = { sort: { groups: Group[] }; fit: Fit; step: {}; done: never }[N["kind"]];
export type Options = {
  suite: string;
  tier: Tier;
  passes: number; // a safety net, not how runs converge: that is deciding what's worth fixing
  base: string;
  protected: string[]; // signed-off files no fix may edit
  log: string; // review's log.jsonl, for escape tracking and cost comparisons
  setup?: string;
};
export type Deps = {
  git: Git;
  sh: (cmd: string) => { ok: boolean; out: string }; // at the repo root
  review: Review;
  runTicket: RunTicket;
  author: <N extends Need>(need: N) => Promise<Answer<N>>;
};

export class Rejected extends Error {}

/** Every commit cleanup makes passed the suite. Every problem ends fixed, dropped or escalated. Every escalation is listed, and drops and escalations are known. A crashed ticket is escalated. A ticket retries at most once. No commit cleanup makes edits a protected path. converged is true only if the last pass changed nothing and nothing crashed. unreviewed lists every commit cleanup made that no later review saw. A bad answer throws Rejected before any change, so its need stays pending. */
export const cleanup = async (o: Options, d: Deps): Promise<Report> => {
  const { git } = d;
  const fixed: string[] = [], escalations: string[] = [], gaps: string[] = [], known: Known[] = [];
  const remember = (text: string) => known.push({ id: `K${known.length + 1}`, text });
  const drop = (what: string, why: string) => remember(`${what} Dropped: ${why}`);
  // Escalations are known too, so later passes don't raise them again without new evidence.
  const escalate = (what: string, why: string) => (escalations.push(`${what}: ${why}`), remember(`${what} Escalated: ${why}`));
  const isProtected = (f: string) => under(f, o.protected);
  const ask = async <N extends Need>(need: N, check?: (a: Answer<N>) => string | null) => {
    const a = await d.author(need);
    const why = check?.(a);
    if (why) throw new Rejected(why);
    return a;
  };
  // --no-renames keeps a moved file's old path.
  const changed = () => [
    ...git("diff", "-z", "--name-only", "--no-renames", "HEAD").split("\0"),
    ...git("ls-files", "-z", "-o", "--exclude-standard").split("\0"),
  ].filter(Boolean);
  // Rejects before any change, so the need stays pending.
  const commit = (message: string) => {
    const files = changed();
    if (!files.length) return;
    if (files.some(isProtected)) throw new Rejected(`Protected paths can't change: ${files.filter(isProtected).join(", ")}`);
    const suite = d.sh(o.suite);
    if (!suite.ok) throw new Rejected(`The suite fails, so nothing was committed:\n${suite.out}`);
    git("add", "-A");
    git("commit", "-qm", message);
  };
  const runStep = async (s: (typeof STEPS)[number]) => {
    if (s.needed && !s.needed(git)) return;
    await ask({ kind: "step", step: s, base: o.base }, () => s.verify?.(git) ?? null);
    commit(s.name);
  };
  const run = async (t: Ticket): Promise<TicketResult | null> => {
    try {
      return await d.runTicket(t);
    } catch (e) {
      // Its findings still need an end, and only the human is left to decide them.
      escalate(t.title, `its ticket crashed: ${msg(e)}`);
      return gaps.push(`ticket "${t.title}" crashed: ${msg(e)}`), null;
    }
  };
  const attempt = async (t: Ticket) => {
    const result = await run(t);
    return result && { result, fit: await ask({ kind: "fit", ticket: t, result }, checkFit(result)) };
  };

  if (git("status", "--porcelain") || !d.sh(o.suite).ok) throw new Rejected("Commit first, and the suite must pass.");
  let reviewed = git("rev-parse", "HEAD"); // HEAD as the last finished review saw it
  for (const s of STEPS.filter((s) => s.when === "start")) await runStep(s);
  let pass = 0;
  const done = (converged: boolean): Report => ({
    converged, fixed, escalations, known, passes: pass, gaps,
    unreviewed: git("log", "--format=%s", `${reviewed}..HEAD`).split("\n").filter(Boolean),
  });
  while (pass < o.passes) {
    pass++;
    const before = git("rev-parse", "HEAD");
    let found;
    // Fixes are new code, so every pass reviews all of base..HEAD. A fix never starts a nested run.
    try {
      found = await d.review({ tier: o.tier, known: [...known], base: o.base, log: o.log });
    } catch (e) {
      gaps.push(`review crashed on pass ${pass}: ${msg(e)}`);
      break;
    }
    reviewed = before;

    // Sort: each finding gets one action. The author's own fixes commit before any ticket runs.
    const reopened = <F extends Finding>(p: F): F => (p.reopens ? { ...p, reopens: { ...p.reopens, known: known.find((k) => k.id === p.reopens?.id)?.text } } : p);
    const items: Finding[] = [...found.proven, ...found.unproven].map(reopened);
    const { groups } = items.length ? await ask({ kind: "sort", items }, (a) => checkSort(a.groups, items)) : { groups: [] };
    const fixes = groups.filter((g) => g.action === "fix");
    if (!fixes.length !== !changed().length) throw new Rejected("Edit the tree exactly when a group is fix.");
    commit(fixes.map((g) => g.reason).join("\n"));
    for (const g of groups) {
      if (g.action === "ticket") continue;
      if (g.action === "fix") fixed.push(g.reason);
      for (const p of g.ids.map((i) => items[i])) {
        if (g.action === "drop") drop(`${where(p)} ${p.summary}`, g.reason);
        else if (g.action === "escalate") escalate(`${where(p)} ${p.summary}`, g.reason);
      }
    }

    // Tickets: one per group, so findings that share a cause get one fix with all their tests.
    for (const g of groups.filter((g) => g.action === "ticket")) {
      let ticket = toTicket(g, g.ids.map((i) => items[i] as Proven), o, git("rev-parse", "HEAD"));
      if (ticket.scope.every(isProtected)) {
        escalate(ticket.title, `the fix needs protected ${ticket.scope.join(", ")}`);
        continue;
      }
      let a = await attempt(ticket);
      if (a?.fit.action === "retry") {
        ticket = { ...ticket, task: `${ticket.task}\n\nAn earlier attempt was sent back: ${a.fit.reason}`, scope: a.fit.scope ?? ticket.scope };
        a = await attempt(ticket);
        if (a?.fit.action === "retry") a.fit = { ...a.fit, action: a.result.status === "stop" ? "escalate" : "drop" }; // one retry keeps runs bounded
      }
      if (!a) continue;
      const { result, fit } = a;
      if (fit.action === "accept" && result.status === "pass") {
        try {
          git("cherry-pick", result.sha);
          fixed.push(ticket.title);
        } catch (e) {
          git("cherry-pick", "--abort");
          gaps.push(`cherry-pick of "${ticket.title}" failed: ${msg(e)}`);
        }
      } else if (fit.action === "escalate") escalate(ticket.title, fit.reason);
      else drop(ticket.title, `at fit, ${fit.reason}`);
    }

    for (const s of STEPS.filter((s) => s.when === "each pass")) await runStep(s);

    if (git("rev-parse", "HEAD") === before) return done(!gaps.length);
  }
  return done(false); // the cap or a crash
};

export const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const where = (p: Problem) => `${p.file}${p.line ? `:${p.line}` : ""}`;
type Finding = Proven | Unproven;
const checkSort = (groups: Group[], items: Finding[]) => {
  const ids = groups.flatMap((g) => g.ids).sort((a, b) => a - b);
  if (ids.join() !== [...items.keys()].join()) return `Put each id from 0 to ${items.length - 1} in exactly one group.`;
  if (groups.some((g) => !g.ids.length)) return "Every group needs at least one id.";
  const proven = (g: Group) => g.ids.map((i) => "test" in items[i]);
  if (groups.some((g) => g.action === "ticket" && proven(g).includes(false))) return "A ticket takes only proven items.";
  return groups.some((g) => g.action === "fix" && proven(g).includes(true)) ? "A proven item goes in a ticket, not fix." : null;
};
const checkFit = (result: TicketResult) => (a: Fit) => (a.action === "accept" && result.status !== "pass" ? "Only a pass can be accepted." : null);
// Several findings' tests concatenate, since each adds distinct files. The title names the fix, not the bug.
const toTicket = (g: Group, items: Proven[], o: Options, base: string): Ticket => ({
  title: (items.length > 1 ? g.reason : items[0].fix).trim().split(/\n|(?<=\.)\s/)[0],
  task: [...(items.length > 1 ? [g.reason] : []), ...items.map((p) => `${where(p)} ${p.summary} Fix: ${p.fix}`), "", STALE].join("\n"),
  scope: [...new Set(items.map((p) => p.file))],
  deny: o.protected,
  check: items.map((p) => `(${p.check})`).join(" && "),
  suite: o.suite,
  test: items.map((p) => p.test).join(""),
  tier: o.tier,
  base,
  ...(o.setup && { setup: o.setup }),
});
