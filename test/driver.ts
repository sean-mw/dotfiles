// Glue tests for home/.claude/skills/cleanup/driver.ts, against the fakes.
// Run with `bun test/driver.ts`.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Need, Options, Report, Unproven } from "../home/.claude/skills/cleanup/contracts.ts";
import { cleanup, drive, Rejected } from "../home/.claude/skills/cleanup/driver.ts";
import { type Claim, fakeReview, type Said } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { type AgentDoes, fakeTicket } from "./fakes/ticket.ts";
import { assert, repo, run, sh, throws, tmp } from "./harness.ts";

const claim = (n: number, file = "a.txt", line = 1): Claim => ({
  file, line, summary: `bug ${n} in ${file}`, fix: `fix ${file}`,
  check: `sh t${n}.cleanup-${n}.sh`, test: { path: `t${n}.cleanup-${n}.sh`, body: `grep -q fixed ${file}\n` },
});
const unproven = (n: number, file = "b.txt"): Unproven => ({ file, line: 1, summary: `note ${n}`, reason: "no test" });
const fix = (...files: string[]): AgentDoes => ({ files: Object.fromEntries(files.map((f) => [f, "fixed\n"])) });
const FOLD = "Fold the cleanup tests into the suite";

// The author takes answer's reply, or else accepts everything and folds.
function author(answer: (need: any) => unknown, needs: string[]) {
  return async (need: Need): Promise<any> => {
    needs.push(need.kind === "step" ? need.step.when : need.kind);
    const a = answer(need);
    if (a !== undefined) return a;
    if (need.kind === "plan") return { groups: need.items.map((_, i) => ({ action: "ticket", ids: [i], reason: "worth it" })) };
    if (need.kind === "fit") return { action: "accept", reason: "fits" };
    if (need.kind === "triage") return { items: [] };
    if (need.kind === "step" && need.step.name === FOLD) sh("cd $(git rev-parse --show-toplevel) && for f in $(git ls-files | grep cleanup-); do git mv $f $(echo $f | sed 's/.cleanup-[0-9]*//'); done");
    return {};
  };
}
type Script = { said: Said[]; agent?: AgentDoes[]; opts?: Partial<Options>; answer?: (need: any) => unknown; sub?: boolean };
function live(s: Script) {
  const sb = fakeSandbox();
  return { git: (...a: string[]) => sb.git(".", ...a), sh: (c: string) => sb.sh(c, "."), review: fakeReview(s.said), runTicket: fakeTicket(s.agent ?? []) };
}
const options = (o: Partial<Options> = {}): Options =>
  ({ suite: "true", tier: "normal", passes: 3, base: sh("git rev-parse HEAD"), protected: [], log: resolve(tmp("log"), "log.jsonl"), ...o });
async function go(s: Script) {
  repo();
  if (s.sub) sh("mkdir sub && touch sub/x && git add -A && git commit -qm sub"), process.chdir("sub");
  const needs: string[] = [];
  const deps = live(s);
  const report: Report = await cleanup(options(s.opts), { ...deps, author: author(s.answer ?? (() => undefined), needs) });
  return { ...report, needs, review: deps.review, runTicket: deps.runTicket, log: sh("git log --format=%s").split("\n") };
}
const rejects = (s: Script) => throws(() => go(s), Rejected);

await run([
  ["converges when a pass changes nothing", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, {}], agent: [fix("a.txt")] });
    assert(r.converged && r.passes === 2 && r.fixed.join() === "bug 1 in a.txt" && !r.unreviewed.length, JSON.stringify(r));
    assert(r.log.join() === `${FOLD},bug 1 in a.txt,init`, r.log.join());
  }],
  ["the cap stops the run and lists the last pass's commits as unreviewed", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }], agent: [fix("a.txt")], opts: { passes: 1 } });
    assert(!r.converged && r.passes === 1 && r.unreviewed.join() === `${FOLD},bug 1 in a.txt`, JSON.stringify(r));
  }],
  ["a crash is a gap, not converged, and a review crash leaves the earlier pass unreviewed", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, new Error("died")], agent: [fix("a.txt")] });
    assert(!r.converged && r.gaps.length === 1 && r.gaps[0].includes("died") && r.unreviewed.length === 2, JSON.stringify(r));
    const t = await go({ said: [{ proven: [claim(1)] }], agent: [new Error("agent died")] });
    assert(!t.converged && t.gaps.length === 1 && t.passes === 1, JSON.stringify(t));
  }],
  ["plan: a root is one ticket with every test, and a drop goes to known", async () => {
    const groups = [{ action: "root", ids: [1, 0], reason: "One cause. Fix it." }, { action: "drop", ids: [2], reason: "rare" }];
    const said = () => [{ proven: [claim(1), claim(2, "b.txt"), claim(3, "a.txt", 3)] }, {}];
    const r = await go({ said: said(), agent: [fix("a.txt", "b.txt")], answer: (n) => (n.kind === "plan" ? { groups } : undefined) });
    const [t] = r.runTicket.calls;
    assert(r.runTicket.calls.length === 1 && t.title === "One cause." && t.scope.join() === "b.txt,a.txt", JSON.stringify(t));
    assert(t.check === "(sh t2.cleanup-2.sh) && (sh t1.cleanup-1.sh)" && r.fixed.join() === "One cause.", t.check);
    assert(r.review.calls[1].known.map((k) => k.text).join() === "a.txt:3 bug 3 in a.txt Dropped: rare", JSON.stringify(r.known));
    await rejects({ said: said(), answer: (n) => (n.kind === "plan" ? { groups: groups.slice(0, 1) } : undefined) });
    await rejects({ said: said(), answer: (n) => (n.kind === "plan" ? { groups: [{ ...groups[0], action: "ticket" }, groups[1]] } : undefined) });
    await rejects({ said: said(), answer: (n) => (n.kind === "plan" ? { groups: [...groups, { action: "ticket", ids: [], reason: "none" }] } : undefined) });
  }],
  ["fit: a retry reruns once with its reason and scope, and a second retry drops a fail", async () => {
    const answer = (n: Need) => (n.kind === "fit" ? { action: "retry", reason: "wrong layer", scope: ["a.txt", "b.txt"] } : undefined);
    const r = await go({ said: [{ proven: [claim(1)] }], agent: [fix("b.txt"), fix("b.txt")], opts: { protected: ["c.txt"] }, answer });
    const [, again] = r.runTicket.calls;
    assert(r.runTicket.calls.length === 2 && again.task.includes("wrong layer") && again.scope.join() === "a.txt,b.txt" && again.deny?.join() === "c.txt", JSON.stringify(again));
    assert(r.known[0].text.includes("Dropped at fit") && !r.escalations.length && !r.fixed.length, JSON.stringify(r));
  }],
  ["fit: a stop can't be accepted, and a second retry escalates it", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }], agent: [{ stop: "p" }, { stop: "p" }], answer: (n) => (n.kind === "fit" ? { action: "retry", reason: "try b" } : undefined) });
    assert(r.escalations.length === 1 && !r.known.length, JSON.stringify(r));
    await rejects({ said: [{ proven: [claim(1)] }], agent: [{ stop: "p" }] });
  }],
  ["triage: a fix is committed only on a green suite, and an item left out is dropped", async () => {
    const answer = (n: Need) => {
      if (n.kind !== "triage") return;
      sh("echo tidy > b.txt");
      return { items: [{ id: 0, action: "fix", reason: "b.txt:1 tidy" }, { id: 1, action: "escalate", reason: "needs you" }] };
    };
    const r = await go({ said: [{ unproven: [unproven(0), unproven(1), unproven(2)] }, {}], answer });
    assert(r.log[0] === "b.txt:1 tidy" && r.fixed.join() === "b.txt:1 tidy" && r.escalations.length === 1, JSON.stringify(r));
    assert(r.known.length === 1 && r.known[0].text.startsWith("b.txt:1 note 2") && r.converged, JSON.stringify(r.known));
    await rejects({ said: [{ unproven: [unproven(0)] }], opts: { suite: "test ! -e b.txt.bak" }, answer: (n) => (n.kind === "triage" ? (sh("touch b.txt.bak"), { items: [{ id: 0, action: "fix", reason: "b" }] }) : undefined) });
    await rejects({ said: [{ unproven: [unproven(0)] }], answer: (n) => (n.kind === "triage" ? { items: [{ id: 0, action: "fix", reason: "b" }] } : undefined) });
  }],
  ["a finding that needs a protected path escalates, and no edit to one, even a rename, is committed", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, {}], opts: { protected: ["a.txt"] } });
    assert(!r.runTicket.calls.length && r.escalations[0].includes("protected") && r.converged, JSON.stringify(r));
    for (const edit of ["echo x > b.txt", "git mv b.txt z.txt"]) {
      const fixIt = (n: Need) => (n.kind === "triage" ? (sh(edit), { items: [{ id: 0, action: "fix", reason: "b" }] }) : undefined);
      await rejects({ said: [{ unproven: [unproven(0)] }], opts: { protected: ["b.txt"] }, answer: fixIt });
    }
  }],
  ["steps run at start and each pass, and a step that fails verify is rejected", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, { proven: [claim(2, "b.txt")] }, {}], agent: [fix("a.txt"), fix("b.txt")] });
    assert(r.needs.join() === "start,plan,fit,each pass,plan,fit,each pass", r.needs.join());
    await rejects({ said: [{ proven: [claim(1)] }], agent: [fix("a.txt")], answer: (n) => (n.kind === "step" ? {} : undefined) });
  }],
  ["a run started in a subdirectory still folds tests added at the root", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, {}], agent: [fix("a.txt")], sub: true });
    assert(r.needs.join() === "start,plan,fit,each pass" && r.converged, r.needs.join());
  }],
  ["a run pauses at each need and resumes from state.json without redoing a call, outside the repo", async () => {
    repo();
    const deps = live({ said: [{ proven: [claim(1)] }, {}], agent: [fix("a.txt")] });
    await throws(() => drive(".cleanup-run", deps, { start: options() }), Rejected); // its state.json would get committed
    const dir = resolve(tmp("run"), "new"); // start makes DIR
    const kinds: string[] = [];
    const step = async (input: object) => kinds.push((await drive(dir, deps, input)).kind);
    await step({ start: options() });
    await step({ answer: {} });
    await step({});
    await step({ answer: { groups: [{ action: "ticket", ids: [0], reason: "worth it" }] } });
    await step({ answer: { action: "accept", reason: "fits" } });
    const state = readFileSync(resolve(dir, "state.json"), "utf8");
    await throws(() => drive(dir, deps, { answer: {} }), Rejected); // the marked file is still there
    assert(readFileSync(resolve(dir, "state.json"), "utf8") === state, "a rejected answer changed state.json");
    sh("git mv t1.cleanup-1.sh t1.sh");
    await step({ answer: {} });
    assert(kinds.join() === "step,plan,plan,fit,step,done", kinds.join());
    assert(deps.review.calls.length === 2 && deps.runTicket.calls.length === 1 && sh("git log --format=%s").split("\n").length === 3);
  }],
]);
