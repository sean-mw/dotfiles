// Tests for home/.claude/skills/cleanup/review.ts, with stand-in agents. Run
// with `bun test/review.ts`.
import { mock } from "bun:test";
import { execSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

type Report = { findings: { file: string; line?: number; summary: string; fix: string }[]; design: { summary: string; evidence: string[] }[] };
// Each finder takes the next report, or throws an Error put there. The prover
// commits a test for each entry in tests, keyed by finding number, that exits
// with the given code, and reports its check. With name, the test file is
// named that. With edit, the commit also appends to that file. With empty, it
// commits no file. It reports skipped as unproven and same as is. With tests null, the prover
// returns no structured output.
let reports: (Report | Error)[] = [];
let skipped: { id: number; reason: string }[] = [];
let same: number[][] = [];
let tests: Record<number, number | { code: number; name?: string; edit?: string; empty?: true }> | null = {};
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      if (!options.outputFormat.schema.properties.proofs) {
        const r = reports.shift()!;
        if (r instanceof Error) throw r;
        yield { type: "result", subtype: "success", structured_output: r };
        return;
      }
      if (!tests) return yield { type: "result", subtype: "success" };
      const proofs = Object.entries(tests).map(([id, t]) => {
        const { code, name = `f${id}.cleanup-1.check.js`, edit = "", empty = false } = typeof t === "number" ? { code: t } : t;
        const check = `bun ${name}`;
        if (!empty) writeFileSync(resolve(options.cwd, name), `process.exit(${code});\n`);
        if (edit) appendFileSync(resolve(options.cwd, edit), "fix\n");
        sh(`git add -A && git commit -q --no-verify --allow-empty -m '${check}' -m 'Co-Authored-By: t <t@t>'`, options.cwd);
        return { id: Number(id), check };
      });
      yield { type: "result", subtype: "success", structured_output: { proofs, unproven: skipped, same } };
    })(),
}));
const { main } = await import("../home/.claude/skills/cleanup/review.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const finding = (line: number, summary = `bug ${line}`) => ({ file: "a.js", line, summary, fix: "f" });
// Everything about the caller's checkout that review.ts must leave alone.
const checkout = () => sh("git rev-parse HEAD && git ls-files -s && git status --porcelain --untracked-files=all && git diff && git worktree list");
let before = "";

// A repo whose checkout has staged, unstaged and untracked changes. Returns
// the directory for review.ts's output.
function setup() {
  process.chdir(mkdtempSync(resolve(tmpdir(), "review-repo-")));
  writeFileSync("a.js", "1\n");
  sh("git init -q -b main && git add -A && git commit -qm init");
  writeFileSync("a.js", "1\n2\n");
  sh("git add a.js");
  appendFileSync("a.js", "3\n");
  writeFileSync("new.js", "x\n");
  reports = [];
  tests = {};
  skipped = [];
  same = [];
  before = checkout();
  return mkdtempSync(resolve(tmpdir(), "review-dir-"));
}
async function review(dir: string, ...args: string[]) {
  let out = "";
  const log = console.log;
  console.log = (...a: unknown[]) => void (out += a.join(" "));
  try {
    assert((await main([dir, ...args])) === 0);
  } finally {
    console.log = log;
  }
  return JSON.parse(out) as {
    findings: { summary: string; test: string }[];
    unproven: { summary: string; reason?: string; raised: number }[];
    design: { summary: string; raised: number }[];
    stats: { reviewers: number[]; merged: number; failed: number };
  };
}

const cases: [string, () => Promise<void>][] = [
  ["items that make the same point arrive once, with how many reviewers raised them", async () => {
    const dir = setup();
    reports = [
      { findings: [finding(1), finding(2)], design: [{ summary: "split it", evidence: ["a.js:1"] }] },
      { findings: [finding(1, "bug 1 again")], design: [{ summary: "split it, reworded", evidence: ["a.js:2"] }] },
    ];
    // Findings are numbered first: bug 1, bug 2, bug 1 again, then the two design notes.
    same = [[1, 3], [4, 5]];
    const out = await review(dir, "--reviewers", "2");
    assert(out.unproven.map((u) => `${u.summary}/${u.raised}`).join() === "bug 1/2,bug 2/1", JSON.stringify(out.unproven));
    assert(out.design.map((d) => `${d.summary}/${d.raised}`).join() === "split it/2" && out.stats.merged === 3, JSON.stringify(out));
  }],
  ["a proven finding gets its patch, and an unprovable one is unproven with the prover's reason", async () => {
    const dir = setup();
    reports = [{ findings: [finding(1), finding(2)], design: [] }];
    tests = { 1: 1 };
    skipped = [{ id: 2, reason: "cosmetic" }];
    const out = await review(dir, "--reviewers", "1");
    assert(out.findings.length === 1 && readFileSync(out.findings[0].test, "utf8").includes("f1.cleanup-1.check.js"));
    assert(out.unproven.map((u) => `${u.summary}: ${u.reason}`).join() === "bug 2: cosmetic", JSON.stringify(out.unproven));
  }],
  ["a patch that changes an existing file, lacks the cleanup marker or is empty is unproven", async () => {
    const dir = setup();
    reports = [{ findings: [finding(1), finding(2), finding(3), finding(4)], design: [] }];
    // 3 edits a marked file, so only the added-files rule catches it.
    tests = { 1: 1, 2: { code: 1, name: "f2.check.js" }, 3: { code: 1, edit: "f1.cleanup-1.check.js" }, 4: { code: 1, empty: true } };
    const out = await review(dir, "--reviewers", "1");
    assert(out.findings.map((f) => f.summary).join() === "bug 1" && out.unproven.map((u) => u.summary).join() === "bug 2,bug 3,bug 4", JSON.stringify(out));
  }],
  ["a pre-existing finding skips proof and is unproven", async () => {
    const dir = setup();
    reports = [{ findings: [{ ...finding(1), preexisting: true }], design: [] }];
    tests = { 1: 1 };
    const out = await review(dir, "--reviewers", "1");
    assert(!out.findings.length && out.unproven.length === 1 && (out.unproven[0] as any).preexisting, JSON.stringify(out));
  }],
  ["a finding whose check passes is dropped", async () => {
    const dir = setup();
    reports = [{ findings: [finding(1)], design: [] }];
    tests = { 1: 0 };
    const out = await review(dir, "--reviewers", "1");
    assert(!out.findings.length && !out.unproven.length, JSON.stringify(out));
  }],
  ["design feedback without evidence is unproven", async () => {
    const dir = setup();
    reports = [{ findings: [], design: [{ summary: "shown", evidence: ["a.js:1"] }, { summary: "opinion", evidence: [] }] }];
    const out = await review(dir, "--reviewers", "1");
    assert(out.design.map((d) => d.summary).join() === "shown" && out.unproven.map((u) => u.summary).join() === "opinion");
  }],
  ["each pass appends its stats to log.jsonl", async () => {
    const dir = setup();
    reports = [{ findings: [finding(1)], design: [] }, { findings: [], design: [] }];
    tests = { 1: 1 };
    await review(dir, "--reviewers", "1");
    await review(dir, "--reviewers", "1");
    const log = readFileSync(resolve(dir, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert(log.map((l) => `${l.reviewers}/${l.proven}`).join() === "1/1,0/0", JSON.stringify(log));
  }],
  ["a second pass keeps the first pass's patches", async () => {
    const dir = setup();
    reports = [{ findings: [finding(1)], design: [] }, { findings: [finding(2)], design: [] }];
    tests = { 1: 1 };
    const [first] = (await review(dir, "--reviewers", "1")).findings;
    const [second] = (await review(dir, "--reviewers", "1")).findings;
    assert(first.test !== second.test && readFileSync(first.test, "utf8").includes("f1.cleanup-1.check.js"));
  }],
  ["a pass goes on without a finder that throws, and counts it", async () => {
    const dir = setup();
    reports = [new Error("finder died"), { findings: [finding(1)], design: [] }];
    const out = await review(dir, "--reviewers", "2");
    assert(out.unproven.length === 1 && out.stats.failed === 1, JSON.stringify(out.stats));
  }],
  ["an agent without structured output fails clearly, and a finder counts as failed", async () => {
    const dir = setup();
    reports = [undefined as any, { findings: [finding(1)], design: [] }];
    const out = await review(dir, "--reviewers", "2");
    assert(out.stats.failed === 1 && out.unproven.length === 1, JSON.stringify(out.stats));
    reports = [{ findings: [finding(1)], design: [] }];
    tests = null;
    const e = await main([dir, "--reviewers", "1"]).then(() => null, (e) => e);
    assert(e?.message.includes("without structured output"), String(e));
  }],
  ["the worktree is removed when every finder throws", async () => {
    const dir = setup();
    reports = [new Error("finder died")];
    assert(await main([dir, "--reviewers", "1"]).then(() => false, () => true), "it throws");
    assert(sh("git worktree list").split("\n").length === 1, sh("git worktree list"));
  }],
];

function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
let failed = 0;
for (const [name, fn] of cases) {
  try {
    await fn();
    assert(checkout() === before, `the caller's checkout changed:\n${checkout()}`);
    console.log("pass", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, String(e));
  }
}
process.exit(failed ? 1 : 0);
