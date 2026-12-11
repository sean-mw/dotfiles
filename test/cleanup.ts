// Tests for home/.claude/skills/cleanup/cleanup.ts, with stand-in review.ts
// and run.ts that play canned outcomes from a plan file. Run with
// `bun test/cleanup.ts`.
import { execSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { parse } from "yaml@2.9.1";

const { main } = await import("../home/.claude/skills/cleanup/cleanup.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const stubs = mkdtempSync(resolve(tmpdir(), "cleanup-stubs-"));
// Each stand-in takes the next entry of its list in $PLAN and logs its args.
// A review entry is its output, or an exit code. A run entry is an exit code,
// and a PASS commits a marked test file in the stand-in's worktree.
const stub = (name: string, body: string) => {
  const path = resolve(stubs, name);
  writeFileSync(path, `#!/usr/bin/env bun
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
const args = process.argv.slice(2);
const plan = JSON.parse(readFileSync(process.env.PLAN, "utf8"));
const ticket = args.at(-1).endsWith(".md") ? readFileSync(args.at(-1), "utf8") : "";
const base = /^base: "(.+)"$/m.exec(ticket)?.[1];
appendFileSync(process.env.PLAN + ".log", JSON.stringify({ name: "${name}", args, ticket, base: base && execSync("git rev-parse " + base).toString().trim() }) + "\\n");
${body}
`);
  chmodSync(path, 0o755);
  return path;
};
process.env.CLEANUP_REVIEW = stub("review", `const next = plan.review.shift();
writeFileSync(process.env.PLAN, JSON.stringify(plan));
if (typeof next === "number") process.exit(next);
console.log(JSON.stringify(next));`);
process.env.CLEANUP_RUN = stub("run", `const code = plan.run.shift();
writeFileSync(process.env.PLAN, JSON.stringify(plan));
if (code === 4) process.exit(4);
if (code === 0) {
  const wt = mkdtempSync("/tmp/cleanup-wt-");
  execSync("git worktree add -q --detach " + wt);
  writeFileSync(wt + "/a.cleanup-1.test.js", "test\\n");
  execSync("git add -A && git commit -qm fix", { cwd: wt });
  console.log("PASS " + execSync("git rev-parse HEAD", { cwd: wt }).toString());
  execSync("git worktree remove --force " + wt);
} else console.log(code === 3 ? "STOP on attempt 1\\nwiden the scope" : "FAIL after 3 attempts");
process.exit(code);`);

const F = { file: "a.js", line: 1, summary: "bug", fix: "Fix a.", check: "true", test: resolve(stubs, "1.patch") };
let dir = "";
let flag = "";
// A clean repo, a suite that fails while \`flag\` exists, and a plan.
function setup(review: unknown[], run: number[] = []) {
  const tmp = mkdtempSync(resolve(tmpdir(), "cleanup-"));
  dir = resolve(tmp, "run");
  flag = resolve(tmp, "suite-fails");
  process.chdir(mkdtempSync(resolve(tmpdir(), "cleanup-repo-")));
  writeFileSync("a.js", "1\n");
  sh("git init -q -b main && git add -A && git commit -qm init");
  process.env.PLAN = resolve(tmp, "plan.json");
  writeFileSync(process.env.PLAN, JSON.stringify({ review, run }));
  writeFileSync(`${process.env.PLAN}.log`, "");
}
const calls = (name: string) => readFileSync(`${process.env.PLAN}.log`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((c) => c.name === name);
const empty = { findings: [], unproven: [], design: [] };
async function cli(...args: string[]) {
  let out = "";
  const log = console.log;
  const err = console.error;
  console.log = console.error = (...a: unknown[]) => void (out += a.join(" "));
  try {
    const code = await main(args);
    return { code, out, need: code === 0 && out ? JSON.parse(out) : undefined };
  } finally {
    Object.assign(console, { log, error: err });
  }
}
async function answer(json: unknown, kind?: string) {
  const r = await cli("answer", dir, JSON.stringify(json));
  assert(r.code === 0, r.out);
  if (kind) assert(r.need.kind === kind, `expected ${kind}, got ${r.out}`);
  return r.need;
}
async function start(...args: string[]) {
  const r = await cli("start", dir, "--suite", `test ! -e ${flag}`, ...args);
  assert(r.code === 0, r.out);
  return r.need;
}
// Starts, answers simplify, and plans the first finding as its own ticket.
async function ticketed(kind: string, ...args: string[]) {
  await start(...args);
  await answer({ fixed: [] }, "plan");
  return answer({ groups: [{ action: "ticket", ids: [0], reason: "worth it" }] }, kind);
}
async function toFold(...args: string[]) {
  await ticketed("fit", ...args);
  return answer({ action: "accept", reason: "fits" }, "fold");
}

const cases: [string, () => Promise<void>][] = [
  ["a run reaches done once a pass leaves HEAD unchanged", async () => {
    setup([{ ...empty, findings: [{ ...F, summary: "Bug a\nacross lines. More." }] }, empty], [0]);
    const fold = await toFold();
    assert(fold.items.join() === "a.cleanup-1.test.js", JSON.stringify(fold));
    sh("git mv a.cleanup-1.test.js a.test.js");
    const done = await answer({}, "done");
    const r = done.items[0];
    assert(r.converged && r.passes === 2 && !r.capHit && !r.gaps.length && r.fixed.join() === "[ticket] a.js:1 Bug a", JSON.stringify(r));
    assert(sh("git log --format=%s").split("\n").join() === "Fold the cleanup tests into the suite,fix,init" && !sh("git status --porcelain"));
  }],
  ["next repeats the pending need without rerunning anything", async () => {
    setup([{ ...empty, findings: [F] }], [0]);
    await ticketed("fit");
    const [a, b] = [await cli("next", dir), await cli("next", dir)];
    assert(a.out === b.out && a.need.kind === "fit" && calls("run").length === 1 && calls("review").length === 1);
  }],
  ["a bad answer is rejected and its need stays pending", async () => {
    setup([{ ...empty, unproven: [{ summary: "u1" }, { summary: "u2" }] }]);
    await start();
    await answer({ fixed: [] }, "triage");
    for (const bad of ['{"items":[{"id":0,"action":"drop","reason":"x"}]}', '{"items":[{"id":0,"action":"maybe","reason":"x"},{"id":1,"action":"drop","reason":"x"}]}', "nope"])
      assert((await cli("answer", dir, bad)).code === 1, bad);
    writeFileSync("a.js", "2\n");
    assert((await cli("answer", dir, '{"items":[{"id":0,"action":"drop","reason":"x"},{"id":1,"action":"drop","reason":"x"}]}')).code === 1, "a change with no fix");
    assert((await cli("next", dir)).need.kind === "triage");
    assert((await cli("next")).code === 2, "no DIR is a usage error");
  }],
  ["a retried fit reruns with the reason, and a second retry drops it", async () => {
    setup([{ ...empty, findings: [F] }], [0, 0]);
    const fit = await ticketed("fit");
    // The ticket may have scope as a block list.
    writeFileSync(fit.items[0].ticket, readFileSync(fit.items[0].ticket, "utf8").replace(/^scope: .*$/m, "scope:\n  - a.js"));
    await answer({ action: "retry", reason: "wrong layer", scope: ["a.js", "b.js"] }, "fit");
    const { ticket } = calls("run").filter((c) => c.ticket).at(-1);
    assert(ticket.includes("sent back: wrong layer") && parse(ticket.split("---\n")[1]).scope.join() === "a.js,b.js", ticket);
    const r = (await answer({ action: "retry", reason: "still wrong" }, "done")).items[0];
    assert(r.dropped === 1 && !r.fixed.length && sh("git log --format=%s") === "init", JSON.stringify(r));
    assert(readFileSync(resolve(dir, "known.md"), "utf8").includes("still wrong"));
  }],
  ["root makes one ticket with every test in the group, and drop goes to known.md", async () => {
    const patch = (n: number) => {
      const path = resolve(stubs, `${n}.patch`);
      writeFileSync(path, `diff --git a/t${n}.cleanup-${n}.js b/t${n}.cleanup-${n}.js\nnew file mode 100644\n--- /dev/null\n+++ b/t${n}.cleanup-${n}.js\n@@ -0,0 +1 @@\n+t${n}\n`);
      return path;
    };
    const findings = [{ ...F, test: patch(1), check: "c1" }, { ...F, file: "b.js", test: patch(2), check: "c2" }, { ...F, line: 3, summary: "niche" }];
    setup([{ ...empty, findings, design: [{ summary: "d", evidence: ["c.js:1"] }] }], [1]);
    await start();
    await answer({ fixed: [] }, "plan");
    // The design item joins the root, so it isn't triaged too.
    const groups = [{ action: "root", ids: [1, 0, 3], reason: "One cause. Fix it." }, { action: "drop", ids: [2], reason: "rare" }];
    assert((await cli("answer", dir, JSON.stringify({ groups: [groups[0]] }))).code === 1, "an id left out");
    assert((await cli("answer", dir, JSON.stringify({ groups: [{ ...groups[0], action: "ticket" }, groups[1]] }))).code === 1, "a ticket of two");
    await answer({ groups }, "done");
    const runs = calls("run").filter((c) => c.ticket);
    const head = parse(runs[0].ticket.split("---\n")[1]);
    assert(runs.length === 1 && head.check === "(c2) && (c1)" && head.scope.join() === "b.js,a.js" && runs[0].ticket.includes("# One cause."), runs[0].ticket);
    sh(`git apply ${head.test}`);    assert(existsSync("t1.cleanup-1.js") && existsSync("t2.cleanup-2.js"), "the ticket's patch adds both tests");
    assert(readFileSync(resolve(dir, "known.md"), "utf8").includes("a.js:3 niche Dropped: rare"));
  }],
  ["a reopened finding carries the reason it was dropped", async () => {
    const reopened = { ...F, summary: "worse", reopens: { id: "K1", evidence: "loses data" } };
    setup([{ ...empty, findings: [F, { ...F, file: "b.js" }] }, { ...empty, findings: [reopened] }], [0]);
    await start();
    await answer({ fixed: [] }, "plan");
    await answer({ groups: [{ action: "drop", ids: [0], reason: "rare" }, { action: "ticket", ids: [1], reason: "worth it" }] }, "fit");
    await answer({ action: "accept", reason: "fits" }, "fold");
    sh("git mv a.cleanup-1.test.js a.test.js");
    const plan = await answer({}, "plan");
    assert(plan.items.length === 1 && plan.items[0].reopens.dropped === "a.js:1 bug Dropped: rare", JSON.stringify(plan.items));
  }],
  ["each ticket runs on HEAD after the tickets accepted before it", async () => {
    setup([{ ...empty, findings: [F, { ...F, file: "b.js" }] }], [0, 0]);
    await start();
    await answer({ fixed: [] }, "plan");
    await answer({ groups: [{ action: "ticket", ids: [0], reason: "worth it" }, { action: "ticket", ids: [1], reason: "worth it" }] }, "fit");
    await answer({ action: "accept", reason: "fits" });
    const [, second] = calls("run").filter((c) => c.ticket);
    assert(second.base === sh("git rev-parse HEAD") && sh("git log --format=%s").startsWith("fix"), second.base);
  }],
  ["a fit drop ends the ticket without a rerun", async () => {
    setup([{ ...empty, findings: [F] }], [0, 0]);
    await ticketed("fit");
    const r = (await answer({ action: "drop", reason: "not worth it" }, "done")).items[0];
    assert(calls("run").filter((c) => c.ticket).length === 1 && r.dropped === 1 && !r.fixed.length, JSON.stringify(r));
  }],
  ["fold is rejected while a marked file remains or the suite fails", async () => {
    setup([{ ...empty, findings: [F] }, empty], [0]);
    await toFold();
    assert((await cli("answer", dir, "{}")).code === 1, "a marked file remains");
    sh("git mv a.cleanup-1.test.js a.test.js");
    writeFileSync(flag, "");
    assert((await cli("answer", dir, "{}")).code === 1, "the suite fails");
    assert((await cli("next", dir)).need.kind === "fold");
    sh(`rm ${flag}`);
    await answer({}, "done");
  }],
  ["the pass cap ends the run and is recorded", async () => {
    setup([{ ...empty, findings: [F] }], [0]);
    await toFold("--passes", "1");
    sh("git mv a.cleanup-1.test.js a.test.js");
    const r = (await answer({}, "done")).items[0];
    assert(r.capHit && !r.converged && r.passes === 1 && calls("review").length === 1, JSON.stringify(r));
  }],
  ["a stop comes to fit with its proposal, and a second retry escalates it", async () => {
    setup([{ ...empty, findings: [F] }], [3, 3]);
    const fit = await ticketed("fit");
    assert(fit.items[0].proposal.includes("widen the scope"), JSON.stringify(fit));
    assert((await cli("answer", dir, '{"action":"accept","reason":"x"}')).code === 1, "nothing to accept");
    await answer({ action: "retry", reason: "widened", scope: ["a.js", "b.js"] }, "fit");
    const r = (await answer({ action: "retry", reason: "needs b.js" }, "done")).items[0];
    assert(calls("run").filter((c) => c.ticket).length === 2 && r.escalations.length === 1 && r.escalations[0].includes("needs b.js") && !r.dropped, JSON.stringify(r));
  }],
  ["--base is resolved at start and every pass reviews since it", async () => {
    setup([{ ...empty, findings: [F] }, empty], [0]);
    const base = sh("git rev-parse HEAD");
    await toFold("--base", "HEAD");
    sh("git mv a.cleanup-1.test.js a.test.js");
    await answer({}, "done");
    const bases = calls("review").map((c) => c.args[c.args.indexOf("--base") + 1]);
    assert(bases.join() === `${base},${base}`, bases.join());
  }],
  ["--no-simplify goes straight to review", async () => {
    setup([empty]);
    assert((await start("--no-simplify")).kind === "done", "start prints the first need");
  }],
  ["escalations past 5 go to known.md", async () => {
    setup([{ ...empty, unproven: Array.from({ length: 7 }, (_, i) => ({ summary: `u${i}` })) }]);
    await start();
    await answer({ fixed: [] }, "triage");
    const r = (await answer({ items: Array.from({ length: 7 }, (_, id) => ({ id, action: "escalate", reason: "x" })) }, "done")).items[0];
    assert(r.escalations.length === 5 && r.unlisted === 2, JSON.stringify(r));
    assert(readFileSync(r.known, "utf8").match(/past the cap/g)?.length === 2);
    assert(JSON.parse(readFileSync(resolve(dir, "state.json"), "utf8")).escalations.length === 7, "state keeps every escalation");
  }],
  ["a crashed ticket is a gap, and the run isn't converged", async () => {
    setup([{ ...empty, findings: [F] }], [4]);
    const r = (await ticketed("done")).items[0];
    assert(!r.converged && r.gaps.length === 1 && r.gaps[0].startsWith("run.ts") && r.gaps[0].includes("exited 4"), JSON.stringify(r));
  }],
];

function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
let failed = 0;
for (const [name, fn] of cases) {
  try {
    await fn();
    console.log("pass", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, String(e));
  }
}
process.exit(failed ? 1 : 0);
