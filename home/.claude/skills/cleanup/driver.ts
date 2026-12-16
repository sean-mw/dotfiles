// The driver's glue: the only place the modules meet. A pass is one review of
// everything since base, then sort, tickets, fit and the per-pass steps.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { z } from "zod@4.6.7";
import { ANSWER, type Answer, type Cleanup, type Deps, type Fit, type Group, type Known, type Need, type Options, type Problem, type Proven, type Unproven, type Report, type Ticket, type TicketResult, under } from "./contracts.ts";
import { STALE } from "./prompts.ts";
import { STEPS } from "./steps.ts";

export class Rejected extends Error {}

export const cleanup: Cleanup = async (o, d) => {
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
  // Commits the author's edits. Rejects before any change, so the need stays pending.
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

    // 1. Sort: each finding gets one action. The author's own fixes commit before any ticket runs.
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

    // 2. Tickets: one per group, so findings that share a cause get one fix with all their tests.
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

    // 3. Per-pass steps, such as fold.
    for (const s of STEPS.filter((s) => s.when === "each pass")) await runStep(s);

    if (git("rev-parse", "HEAD") === before) return done(!gaps.length);
  }
  return done(false); // the cap or a crash
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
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

// ── Pausing across processes ──
// state.json journals every result the glue got from git, sh, review,
// runTicket and the author. Each CLI call replays the glue from the top: a
// recorded result stands in for its call, so only calls past the journal's
// end touch the repo. The glue pauses where an answer is missing. This survives
// the author's context being compacted and keeps the glue straight-line code,
// at the cost of the glue having to stay deterministic.
type Entry = { ok: unknown } | { err: string };
export type State = { opts: Options; journal: Entry[] };
class Pause {
  constructor(readonly need: Need) {}
}

export async function resume(s: State, live: Omit<Deps, "author">, answer?: unknown): Promise<Need> {
  const journal = [...s.journal];
  let i = 0;
  const replay = () => {
    const e = journal[i++];
    if ("err" in e) throw new Error(e.err);
    return e.ok;
  };
  const record = (ok: unknown) => (journal.push({ ok }), i++, ok);
  const fail = (e: unknown): never => {
    if (!(e instanceof Rejected)) journal.push({ err: msg(e) }), i++;
    throw e;
  };
  // Journals fn's result, or its promise's, and replays it on later calls.
  const wrap = <A extends unknown[], R>(fn: (...a: A) => R) => (...a: A): R => {
    if (i < journal.length) return replay() as R;
    try {
      const r = fn(...a);
      return (r instanceof Promise ? r.then(record, fail) : record(r)) as R;
    } catch (e) {
      return fail(e);
    }
  };
  const author = async (need: Need) => {
    if (i < journal.length) return replay();
    if (answer === undefined) throw new Pause(need);
    const shape = ANSWER[need.kind as keyof typeof ANSWER].safeParse(answer);
    if (!shape.success) throw new Rejected(z.prettifyError(shape.error));
    answer = undefined;
    return record(shape.data);
  };
  let need: Need;
  try {
    need = { kind: "done", base: s.opts.base, report: await cleanup(s.opts, { git: wrap(live.git), sh: wrap(live.sh), review: wrap(live.review), runTicket: wrap(live.runTicket), author: author as Deps["author"] }) };
  } catch (e) {
    if (!(e instanceof Pause)) throw e; // the journal isn't saved, so a rejected answer leaves no trace
    need = e.need;
  }
  s.journal = journal;
  return need;
}

// One CLI call: start (with opts), next (nothing), or answer.
export async function drive(dir: string, live: Omit<Deps, "author">, input: { start: Options } | { answer: unknown } | {}): Promise<Need> {
  const path = resolve(dir, "state.json");
  if ("start" in input === existsSync(path)) throw new Rejected("start needs a new DIR, and next and answer an existing one.");
  if ("start" in input) {
    mkdirSync(dir, { recursive: true });
    // commit() adds everything, so a run inside the repo would commit its own state.
    const real = realpathSync(dir), top = live.git("rev-parse", "--show-toplevel");
    if ((real === top || real.startsWith(top + sep)) && !ignored(live.git, real)) throw new Rejected(`${dir} is inside the repo and not ignored.`);
  }
  const s: State = "start" in input ? { opts: input.start, journal: [] } : JSON.parse(readFileSync(path, "utf8"));
  const need = await resume(s, live, "answer" in input ? input.answer : undefined);
  writeFileSync(`${path}.tmp`, JSON.stringify(s));
  renameSync(`${path}.tmp`, path);
  return need;
}

const ignored = (git: Deps["git"], f: string) => {
  try {
    return git("check-ignore", "-q", f), true;
  } catch {
    return false;
  }
};
