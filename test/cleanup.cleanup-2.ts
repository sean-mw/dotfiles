// Tests for home/.claude/skills/cleanup/cleanup.ts, with stand-in review.ts
// and run.ts that play canned outcomes from a plan file. Run with
// `bun test/cleanup.ts`.
import { execSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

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
appendFileSync(process.env.PLAN + ".log", JSON.stringify({ name: "${name}", args, ticket: args.at(-1).endsWith(".md") ? readFileSync(args.at(-1), "utf8") : "" }) + "\\n");
${body}
`);
  chmodSync(path, 0o755);
  return path;
};
process.env.CLEANUP_REVIEW = stub("review", `const next = plan.review.shift();
writeFileSync(process.env.PLAN, JSON.stringify(plan));
if (typeof next === "number") process.exit(next);
console.log(JSON.stringify(next));`);
process.env.CLEANUP_RUN = stub("run", `if (args[0] === "--clean") process.exit(execSync("git worktree remove --force " + args[1]) && 0);
const code = plan.run.shift();
writeFileSync(process.env.PLAN, JSON.stringify(plan));
if (code === 4) process.exit(4);
const wt = args[0] === "--worktree" ? args[1] : mkdtempSync("/tmp/cleanup-wt-");
if (args[0] !== "--worktree") execSync("git worktree add -q --detach " + wt);
console.log("worktree " + wt);
if (code === 0) {
  execSync("git checkout -qf --detach " + execSync("git rev-parse HEAD").toString().trim() + " && git clean -fdq", { cwd: wt });
  writeFileSync(wt + "/a.cleanup-1.test.js", "test\\n");
  execSync("git add -A && git commit -qm fix", { cwd: wt });
  console.log("PASS " + execSync("git rev-parse HEAD", { cwd: wt }).toString());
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
}
// Starts, answers simplify, and accepts the first fit.
async function toFold(...args: string[]) {
  await start(...args);
  await answer({ fixed: [] }, "fit");
  return answer({ action: "accept", reason: "fits" }, "fold");
}

const cases: [string, () => Promise<void>][] = [
  ["a fit reject's scope replaces a block-list scope the agent wrote on revise", async () => {
    setup([{ ...empty, findings: [F] }], [3, 0, 0]);
    await start();
    const stop = await answer({ fixed: [] }, "stop");
    const path = stop.items[0].ticket;
    writeFileSync(path, readFileSync(path, "utf8").replace(/^scope: .*$/m, "scope:\n  - a.js"));
    await answer({ action: "revise", reason: "widened" }, "fit");
    await answer({ action: "reject", reason: "wrong layer", scope: ["a.js", "b.js"] }, "fit");
    const { ticket } = calls("run").filter((c) => c.ticket).at(-1);
    assert(ticket.includes("b.js"), ticket);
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
