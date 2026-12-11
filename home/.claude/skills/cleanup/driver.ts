// The driver's glue: the only place the modules meet. See DESIGN.md, Glue.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { type Answer, type Cleanup, type Deps, type Fit, type Group, type Known, type Need, type Options, type Problem, type Proven, type Report, STEPS, type Ticket, type TicketResult, under } from "./contracts.ts";

export class Rejected extends Error {}

export const cleanup: Cleanup = async (o, d) => {
  const { git } = d;
  const fixed: string[] = [], escalations: string[] = [], gaps: string[] = [], known: Known[] = [];
  const drop = (text: string) => known.push({ id: `K${known.length + 1}`, text });
  const isProtected = (f: string) => under(f, o.protected);
  const ask = async <N extends Need>(need: N, check?: (a: Answer<N>) => string | null) => {
    const a = await d.author(need);
    const why = check?.(a);
    if (why) throw new Rejected(why);
    return a;
  };
  // Every changed path from the repo root, whatever the cwd. --no-renames keeps a moved file's old path.
  const changed = () => [
    ...git("diff", "-z", "--name-only", "--no-renames", "HEAD").split("\0"),
    ...git("ls-files", "-z", "-o", "--exclude-standard", "--full-name", ":/").split("\0"),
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
    await ask({ kind: "step", step: s }, () => s.verify?.(git) ?? null);
    commit(s.name);
  };
  const run = async (t: Ticket): Promise<TicketResult | null> => {
    try {
      return await d.runTicket(t);
    } catch (e) {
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
    try {
      found = await d.review({ tier: o.tier, known: [...known], base: o.base, log: o.log });
    } catch (e) {
      gaps.push(`review crashed on pass ${pass}: ${msg(e)}`);
      break;
    }
    reviewed = before;

    // 1. Proven problems: fix alone, fix a shared cause, or drop.
    const { proven, unproven } = found;
    const { groups } = proven.length ? await ask({ kind: "plan", items: proven }, (a) => checkPlan(a.groups, proven.length)) : { groups: [] };
    for (const g of groups) {
      const items = g.ids.map((i) => proven[i]);
      if (g.action === "drop") {
        for (const p of items) drop(`${where(p)} ${p.summary} Dropped: ${g.reason}`);
        continue;
      }
      let ticket = toTicket(g, items, o, git("rev-parse", "HEAD"));
      if (ticket.scope.every(isProtected)) {
        escalations.push(`${ticket.title}: the fix needs protected ${ticket.scope.join(", ")}`);
        continue;
      }
      let a = await attempt(ticket);
      if (a?.fit.action === "retry") {
        ticket = { ...ticket, task: `${ticket.task}\n\nAn earlier attempt was sent back: ${a.fit.reason}`, scope: a.fit.scope ?? ticket.scope };
        a = await attempt(ticket);
        if (a?.fit.action === "retry") a.fit = { ...a.fit, action: a.result.status === "stop" ? "escalate" : "drop" }; // a second retry isn't allowed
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
      } else if (fit.action === "escalate") escalations.push(`${ticket.title}: ${fit.reason}`);
      else drop(`${ticket.title} Dropped at fit: ${fit.reason}`);
    }

    // 2. Unproven problems: the author edits the tree for "fix", and the rest default to drop.
    if (unproven.length) {
      const { items } = await ask({ kind: "triage", items: unproven }, (a) =>
        a.items.some((x) => !unproven[x.id]) || new Set(a.items.map((x) => x.id)).size !== a.items.length ? "Answer each id at most once." : null);
      const fixes = items.filter((x) => x.action === "fix");
      if (!fixes.length !== !changed().length) throw new Rejected("Mark as fix exactly the items your edits fix.");
      commit(fixes.map((x) => x.reason).join("\n"));
      unproven.forEach((u, id) => {
        const x = items.find((x) => x.id === id);
        if (x?.action === "fix") fixed.push(x.reason);
        else if (x?.action === "escalate") escalations.push(`${where(u)} ${u.summary} ${x.reason}`);
        else drop(`${where(u)} ${u.summary} Dropped: ${x?.reason ?? "unproven, so dropped by default at triage"}`);
      });
    }

    // 3. Per-pass steps, such as fold.
    for (const s of STEPS.filter((s) => s.when === "each pass")) await runStep(s);

    if (git("rev-parse", "HEAD") === before) return done(!gaps.length);
  }
  return done(false); // the cap or a crash
};

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const where = (p: Problem) => `${p.file}${p.line ? `:${p.line}` : ""}`;
const checkPlan = (groups: Group[], n: number) => {
  const ids = groups.flatMap((g) => g.ids).sort((a, b) => a - b);
  if (ids.join() !== [...Array(n).keys()].join()) return `Put each id from 0 to ${n - 1} in exactly one group.`;
  if (groups.some((g) => !g.ids.length)) return "Every group needs at least one id.";
  return groups.some((g) => g.action === "ticket" && g.ids.length > 1) ? "A ticket group has one id. Use root for several." : null;
};
const checkFit = (result: TicketResult) => (a: Fit) => (a.action === "accept" && result.status !== "pass" ? "Only a pass can be accepted." : null);
// A root group's tests concatenate, since each adds distinct files.
const toTicket = (g: Group, items: Proven[], o: Options, base: string): Ticket => ({
  title: (g.action === "root" ? g.reason : items[0].summary).trim().split(/\n|(?<=\.)\s/)[0],
  task: [...(g.action === "root" ? [g.reason] : []), ...items.map((p) => `${where(p)} ${p.summary} Fix: ${p.fix}`)].join("\n"),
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
// end touch the repo. The glue pauses where an answer is missing.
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
    const a = answer;
    answer = undefined;
    return record(a);
  };
  let need: Need;
  try {
    need = { kind: "done", report: await cleanup(s.opts, { git: wrap(live.git), sh: wrap(live.sh), review: wrap(live.review), runTicket: wrap(live.runTicket), author: author as Deps["author"] }) };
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
