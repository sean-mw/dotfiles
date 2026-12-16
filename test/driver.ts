import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Need, Options, Report } from "../home/.claude/skills/cleanup/driver.ts";
import type { Unproven } from "../home/.claude/skills/cleanup/review.ts";
import { cleanup, Rejected } from "../home/.claude/skills/cleanup/driver.ts";
import { drive } from "../home/.claude/skills/cleanup/replay.ts";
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

function author(answer: (need: any) => unknown, needs: string[]) {
  return async (need: Need): Promise<any> => {
    needs.push(need.kind === "step" ? need.step.when : need.kind);
    const a = answer(need);
    if (a !== undefined) return a;
    if (need.kind === "sort") return { groups: need.items.map((x: object, i: number) => ({ action: "test" in x ? "ticket" : "drop", ids: [i], reason: "worth it" })) };
    if (need.kind === "fit") return { action: "accept", reason: "fits" };
    if (need.kind === "step" && need.step.name === FOLD) sh("for f in $(git ls-files | grep cleanup-); do git mv $f $(echo $f | sed 's/.cleanup-[0-9]*//'); done");
    return {};
  };
}
type Script = { said: Said[]; agent?: AgentDoes[]; opts?: Partial<Options>; answer?: (need: any) => unknown; cwd?: string };
function live(s: Script) {
  const sb = fakeSandbox();
  return { git: sb.git, sh: sb.sh, review: fakeReview(s.said), runTicket: fakeTicket(s.agent ?? []) };
}
const options = (o: Partial<Options> = {}): Options =>
  ({ suite: "true", tier: "normal", passes: 3, base: sh("git rev-parse HEAD"), protected: [], known: [], log: resolve(tmp("log"), "log.jsonl"), ...o });
async function go(s: Script) {
  repo();
  if (s.cwd) sh(`mkdir -p ${s.cwd}`), process.chdir(s.cwd);
  const needs: string[] = [];
  const deps = live(s);
  const report: Report = await cleanup(options(s.opts), { ...deps, author: author(s.answer ?? (() => undefined), needs) });
  return { ...report, needs, review: deps.review, runTicket: deps.runTicket, log: sh("git log --format=%s").split("\n") };
}
const rejects = (s: Script) => throws(() => go(s), Rejected);

await run([
  ["converges when a pass changes nothing", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, {}], agent: [fix("a.txt")] });
    assert(r.converged && r.passes === 2 && r.fixed.join() === "fix a.txt" && !r.unreviewed.length, JSON.stringify(r));
    assert(r.log.join() === `${FOLD},fix a.txt,init`, r.log.join());
  }],
  ["the cap stops the run and lists the last pass's commits as unreviewed", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }], agent: [fix("a.txt")], opts: { passes: 1 } });
    assert(!r.converged && r.passes === 1 && r.unreviewed.join() === `${FOLD},fix a.txt`, JSON.stringify(r));
  }],
  ["a review crash leaves the earlier pass unreviewed", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, new Error("died")], agent: [fix("a.txt")] });
    assert(!r.converged && r.gaps.length === 1 && r.gaps[0].includes("died") && r.unreviewed.length === 2, JSON.stringify(r));
  }],
  ["a crashed ticket is escalated and the run doesn't converge", async () => {
    const t = await go({ said: [{ proven: [claim(1)] }], agent: [new Error("agent died")] });
    assert(!t.converged && t.gaps.length === 1 && t.passes === 1 && t.escalations[0].includes("agent died"), JSON.stringify(t));
  }],
  ["an escalated finding goes to review as known", async () => {
    const groups = [{ action: "ticket", ids: [0], reason: "r" }, { action: "escalate", ids: [1], reason: "needs you" }];
    const r = await go({ said: [{ proven: [claim(1)], unproven: [unproven(0)] }, {}], agent: [fix("a.txt")], answer: (n) => (n.kind === "sort" ? { groups } : undefined) });
    assert(r.review.calls[1].known.map((k) => k.text).join() === "b.txt:1 note 0 Escalated: needs you", JSON.stringify(r.review.calls[1]));
  }],
  ["a reopened item reaches sort with the text it was judged by", async () => {
    const sorts: Need[] = [];
    const again = { ...unproven(1), reopens: { id: "K1", evidence: "worse than judged" } };
    await go({ said: [{ proven: [claim(1)], unproven: [unproven(0)] }, { unproven: [again] }], agent: [fix("a.txt")], answer: (n) => void (n.kind === "sort" && sorts.push(n)) });
    const [item] = sorts[1].kind === "sort" ? sorts[1].items : [];
    assert(item.reopens?.known === "b.txt:1 note 0 Dropped: worth it", JSON.stringify(item));
  }],
  ["sort: findings that share a cause become one ticket with all their tests", async () => {
    const groups = [{ action: "ticket", ids: [1, 0], reason: "Fix the shared cause. Both come from it." }, { action: "drop", ids: [2], reason: "rare" }];
    const r = await go({ said: [{ proven: [claim(1), claim(2, "b.txt"), claim(3, "a.txt", 3)] }, {}], agent: [fix("a.txt", "b.txt")], answer: (n) => (n.kind === "sort" ? { groups } : undefined) });
    const [t] = r.runTicket.calls;
    assert(r.runTicket.calls.length === 1 && t.title === "Fix the shared cause." && t.scope.join() === "b.txt,a.txt", JSON.stringify(t));
    assert(t.check === "(sh t2.cleanup-2.sh) && (sh t1.cleanup-1.sh)" && r.fixed.join() === "Fix the shared cause.", t.check);
    assert(r.review.calls[1].known.map((k) => k.text).join() === "a.txt:3 bug 3 in a.txt Dropped: rare", JSON.stringify(r.known));
  }],
  ["sort: an answer that misplaces an id is rejected", async () => {
    const said = () => [{ proven: [claim(1)], unproven: [unproven(0)] }];
    const ticket = { action: "ticket", ids: [0], reason: "r" }, drop = { action: "drop", ids: [1], reason: "r" };
    for (const groups of [[ticket], [{ ...ticket, ids: [0, 1] }], [ticket, drop, { ...drop, ids: [] }], [{ ...ticket, action: "fix" }, drop]])
      await rejects({ said: said(), answer: (n) => (n.kind === "sort" ? (groups[0].action === "fix" && sh("echo x > b.txt"), { groups }) : undefined) });
  }],
  ["fit: a retry reruns once with its reason and scope, and a second retry drops a fail", async () => {
    const answer = (n: Need) => (n.kind === "fit" ? { action: "retry", reason: "wrong layer", scope: ["a.txt", "b.txt"] } : undefined);
    const r = await go({ said: [{ proven: [claim(1)] }], agent: [fix("b.txt"), fix("b.txt")], opts: { protected: ["c.txt"] }, answer });
    const [, again] = r.runTicket.calls;
    assert(r.runTicket.calls.length === 2 && again.task.includes("wrong layer") && again.scope.join() === "a.txt,b.txt" && again.deny?.join() === "c.txt", JSON.stringify(again));
    assert(r.known[0].text.includes("Dropped: at fit") && !r.escalations.length && !r.fixed.length, JSON.stringify(r));
  }],
  ["fit: a stop can't be accepted, and a second retry escalates it", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }], agent: [{ stop: "p" }, { stop: "p" }], answer: (n) => (n.kind === "fit" ? { action: "retry", reason: "try b" } : undefined) });
    assert(r.escalations.length === 1 && r.known[0].text.includes("Escalated"), JSON.stringify(r));
    await rejects({ said: [{ proven: [claim(1)] }], agent: [{ stop: "p" }] });
  }],
  ["sort: the author's fix commits only on a green suite", async () => {
    const answer = (n: Need) => {
      if (n.kind !== "sort") return;
      sh("echo tidy > b.txt");
      return { groups: [{ action: "fix", ids: [0], reason: "b.txt:1 tidy" }, { action: "escalate", ids: [1], reason: "needs you" }, { action: "drop", ids: [2], reason: "minor" }] };
    };
    const r = await go({ said: [{ unproven: [unproven(0), unproven(1), unproven(2)] }, {}], answer });
    assert(r.log[0] === "b.txt:1 tidy" && r.fixed.join() === "b.txt:1 tidy" && r.escalations.length === 1, JSON.stringify(r));
    assert(r.known.length === 2 && r.known[1].text.startsWith("b.txt:1 note 2") && r.converged, JSON.stringify(r.known));
    await rejects({ said: [{ unproven: [unproven(0)] }], opts: { suite: "test ! -e b.txt.bak" }, answer: (n) => (n.kind === "sort" ? (sh("touch b.txt.bak"), { groups: [{ action: "fix", ids: [0], reason: "b" }] }) : undefined) });
    await rejects({ said: [{ unproven: [unproven(0)] }], answer: (n) => (n.kind === "sort" ? { groups: [{ action: "fix", ids: [0], reason: "b" }] } : undefined) });
  }],
  ["a finding that needs a protected path escalates, and no edit to one, even a rename, is committed", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, {}], opts: { protected: ["a.txt"] } });
    assert(!r.runTicket.calls.length && r.escalations[0].includes("protected") && r.converged, JSON.stringify(r));
    for (const edit of ["echo x > b.txt", "git mv b.txt z.txt"]) {
      const fixIt = (n: Need) => (n.kind === "sort" ? (sh(edit), { groups: [{ action: "fix", ids: [0], reason: "b" }] }) : undefined);
      await rejects({ said: [{ unproven: [unproven(0)] }], opts: { protected: ["b.txt"] }, answer: fixIt });
    }
  }],
  ["steps run at start and each pass, and a step whose reject check fails is rejected", async () => {
    const r = await go({ said: [{ proven: [claim(1)] }, { proven: [claim(2, "b.txt")] }, {}], agent: [fix("a.txt"), fix("b.txt")] });
    assert(r.needs.join() === "start,sort,fit,each pass,sort,fit,each pass", r.needs.join());
    await rejects({ said: [{ proven: [claim(1)] }], agent: [fix("a.txt")], answer: (n) => (n.kind === "step" ? {} : undefined) });
  }],
  ["a run started in a subdirectory runs the suite and commits at the repo root", async () => {
    const answer = (n: Need) => (n.kind === "sort" ? (sh("echo x > ../c.txt"), { groups: [{ action: "fix", ids: [0], reason: "c.txt:1 add" }] }) : undefined);
    const r = await go({ said: [{ unproven: [unproven(0)] }, {}], opts: { suite: "test -e a.txt" }, answer, cwd: "sub" });
    assert(r.log[0] === "c.txt:1 add" && r.converged, JSON.stringify(r));
  }],
  ["a run pauses at each need and resumes from state.json without redoing a call, outside the repo", async () => {
    repo();
    const deps = live({ said: [{ proven: [claim(1)] }, {}], agent: [fix("a.txt")] });
    await throws(() => drive(".cleanup-run", deps, { start: options() }), Rejected);
    const dir = resolve(tmp("run"), "new");
    const kinds: string[] = [];
    const step = async (input: object) => kinds.push((await drive(dir, deps, input)).kind);
    await step({ start: options() });
    await step({ answer: {} });
    await step({});
    await step({ answer: { groups: [{ action: "ticket", ids: [0], reason: "worth it" }] } });
    await step({ answer: { action: "accept", reason: "fits" } });
    const state = readFileSync(resolve(dir, "state.json"), "utf8");
    await throws(() => drive(dir, deps, { answer: {} }), Rejected);
    assert(readFileSync(resolve(dir, "state.json"), "utf8") === state, "a rejected answer changed state.json");
    sh("git mv t1.cleanup-1.sh t1.sh");
    await step({ answer: {} });
    assert(kinds.join() === "step,sort,sort,fit,step,done", kinds.join());
    assert(deps.review.calls.length === 2 && deps.runTicket.calls.length === 1 && sh("git log --format=%s").split("\n").length === 3);
  }],
  ["a malformed answer is rejected and saves nothing", async () => {
    repo();
    const deps = live({ said: [{ proven: [claim(1)] }] });
    const dir = resolve(tmp("run"), "new");
    await drive(dir, deps, { start: options() });
    await drive(dir, deps, { answer: {} });
    const state = readFileSync(resolve(dir, "state.json"), "utf8");
    await throws(() => drive(dir, deps, { answer: { groups: [{ action: "ticket", ids: ["0"], reason: "r" }] } }), Rejected);
    assert(readFileSync(resolve(dir, "state.json"), "utf8") === state, "a rejected answer changed state.json");
  }],
]);
