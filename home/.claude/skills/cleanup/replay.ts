// state.json journals every result the glue got from git, sh, review,
// runTicket and the author. Each CLI call replays the glue from the top: a
// recorded result stands in for its call, so only calls past the journal's
// end touch the repo. The glue pauses where an answer is missing. This survives
// the author's context being compacted and keeps the glue straight-line code,
// at the cost of the glue having to stay deterministic.
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { z } from "zod@4.6.7";
import { ANSWER, type Deps, type Need, type Options } from "./contracts.ts";
import { cleanup, msg, Rejected } from "./driver.ts";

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
