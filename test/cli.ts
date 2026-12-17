import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { main } from "../home/.claude/skills/cleanup/cli.ts";
import type { Unproven } from "../home/.claude/skills/cleanup/review.ts";
import { fakeReview, type Said } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { fakeTicket } from "./fakes/ticket.ts";
import { assert, repo, run, tmp } from "./harness.ts";

const note: Unproven = { file: "b.txt", line: 1, summary: "note 0", reason: "no test" };
function cli(said: Said[]) {
  const sb = fakeSandbox();
  const review = fakeReview(said);
  const out: string[] = [];
  const call = (...args: string[]) => main(args, { git: sb.git, sh: sb.sh, review, runTicket: fakeTicket([]) }, (s) => out.push(s));
  const kind = () => JSON.parse(out.at(-1)!).kind;
  return { call, kind, review, out };
}

await run([
  ["start, next and answer run a whole run, and its known.md seeds the next run's review", async () => {
    repo();
    const first = cli([{ unproven: [note] }, {}]);
    const dir = resolve(tmp("run"), "new");
    assert((await first.call("start", dir, "--suite", "true", "--base", "HEAD")) === 0 && first.kind() === "step", first.out.join());
    assert((await first.call("next", dir)) === 0 && first.kind() === "step");
    await first.call("answer", dir, "{}");
    assert(first.kind() === "sort" && JSON.parse(first.out.at(-1)!).answer_schema, first.out.at(-1));
    await first.call("answer", dir, JSON.stringify({ groups: [{ action: "drop", ids: [0], reason: "minor" }] }));
    assert(first.kind() === "done", first.out.at(-1));
    const known = resolve(dir, "known.md");
    assert(readFileSync(known, "utf8") === "- K1 b.txt:1 note 0 Dropped: minor\n", readFileSync(known, "utf8"));

    const second = cli([{}]);
    const again = resolve(tmp("run"), "new");
    await second.call("start", again, "--suite", "true", "--base", "HEAD", "--known", known);
    await second.call("answer", again, "{}");
    assert(second.review.calls[0].known[0]?.id === "K1" && readFileSync(resolve(again, "known.md"), "utf8").startsWith("- K1 "), JSON.stringify(second.review.calls));
  }],
  ["a bad answer exits 1 and bad usage exits 2", async () => {
    repo();
    const c = cli([{}]);
    const dir = resolve(tmp("run"), "new");
    assert((await c.call("start", dir)) === 2 && (await c.call("start", dir, "--suite", "true", "--nope", "x")) === 2);
    await c.call("start", dir, "--suite", "true", "--base", "HEAD");
    assert((await c.call("answer", dir, "not json")) === 1 && (await c.call("answer", dir, "5")) === 1);
  }],
]);
