// Tests for home/.claude/skills/cleanup/review.ts, with a stand-in reviewer.
// Run with `bun test/review.ts`.
import { mock } from "bun:test";
import { execSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const sh = (cmd: string) => execSync(cmd, { encoding: "utf8" }).trim();
// Like the reviewer: one commit per test, its check as the subject, here with
// a trailer, and a finding for each. With lock set, it then dies holding the
// index lock as a killed reviewer can. With hang set, it touches that file and
// runs until aborted.
let checks: string[] = [];
let lock = false;
let hang = "";
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      for (const check of checks) {
        writeFileSync(check.split(" ")[1], "process.exit(1);\n");
        sh(`git add -A && git commit -q --no-verify -m '${check}' -m 'Co-Authored-By: t <t@t>'`);
      }
      if (lock) writeFileSync(".git/index.lock", "");
      if (hang) {
        writeFileSync(hang, "");
        setInterval(() => {}, 1000);
        await new Promise((_, reject) => options.abortController.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      }
      yield { type: "result", subtype: "success", structured_output: { findings: checks.map((check) => ({ file: "a.js", summary: check, fix: "f", check })) } };
    })(),
}));
const { main } = await import("../home/.claude/skills/cleanup/review.ts");

// A repo with one commit. Returns the directory for review.ts's output.
function setup() {
  process.chdir(mkdtempSync(resolve(tmpdir(), "review-repo-")));
  writeFileSync("a.js", "1\n");
  sh("git init -q && git config user.name t && git config user.email t@t && git add -A && git commit -qm init");
  checks = [];
  lock = false;
  return mkdtempSync(resolve(tmpdir(), "review-dir-"));
}
async function review(dir: string) {
  let out = "";
  const log = console.log;
  console.log = (...a: unknown[]) => void (out += a.join(" "));
  try {
    assert((await main([dir])) === 0);
  } finally {
    console.log = log;
  }
  return JSON.parse(out).findings as { check: string; test?: string }[];
}

const tests: [string, () => Promise<void>][] = [
  ["a finding keeps its test when the commit has a trailer", async () => {
    const dir = setup();
    checks = ["bun one.cleanup-1.check.js"];
    const [f] = await review(dir);
    assert(f.test && readFileSync(f.test, "utf8").includes("one.cleanup-1.check.js"));
  }],
  ["a second pass keeps the first pass's patches", async () => {
    const dir = setup();
    checks = ["bun one.cleanup-1.check.js"];
    const [first] = await review(dir);
    checks = ["bun two.cleanup-1.check.js"];
    await review(dir);
    assert(readFileSync(first.test!, "utf8").includes("one.cleanup-1.check.js"));
  }],
  ["HEAD, partial staging and untracked files are left as they were", async () => {
    const dir = setup();
    const head = sh("git rev-parse HEAD");
    writeFileSync("a.js", "1\n2\n");
    sh("git add a.js");
    writeFileSync("a.js", "1\n2\n3\n");
    writeFileSync("new.js", "x\n");
    const before = sh("git status --porcelain");
    checks = ["bun one.cleanup-1.check.js"];
    await review(dir);
    assert(sh("git status --porcelain") === before && sh("git rev-parse HEAD") === head);
  }],
  ["a failed git add leaves unstaged edits", async () => {
    const dir = setup();
    writeFileSync("a.js", "1\nunstaged\n");
    writeFileSync("unreadable", "x\n");
    chmodSync("unreadable", 0); // makes git add -A fail
    assert(await main([dir]).then(() => false, () => true), "it throws");
    assert(readFileSync("a.js", "utf8").includes("unstaged"));
  }],
  ["a restore that fails is reported, not passed off as a clean review", async () => {
    const dir = setup();
    const before = sh("git rev-parse HEAD && git status --porcelain");
    checks = ["bun one.cleanup-1.check.js"];
    lock = true;
    const log = console.log;
    console.log = () => {};
    const ok = await main([dir]).then((c) => c === 0, () => false).finally(() => (console.log = log));
    sh("rm -f .git/index.lock");
    const after = sh("git rev-parse HEAD && git status --porcelain");
    assert(!ok || after === before, `main returned 0 but left:\n${after}`);
  }],
  ["a failed commit-tree leaves partial staging and untracked files", async () => {
    const dir = setup();
    const env = { ...process.env };
    // No identity anywhere, so commit-tree fails.
    sh("git config --unset user.name && git config --unset user.email && git config user.useConfigOnly true");
    Object.assign(process.env, { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" });
    try {
      writeFileSync("a.js", "1\n2\n");
      sh("git add a.js");
      writeFileSync("a.js", "1\n2\n3\n");
      writeFileSync("new.js", "x\n");
      const before = sh("git status --porcelain");
      assert(await main([dir]).then(() => false, () => true), "it throws");
      const after = sh("git status --porcelain");
      assert(after === before, `before:\n${before}\nafter:\n${after}`);
    } finally {
      process.env = env;
    }
  }],
  ["a SIGTERM mid-review leaves HEAD where it was", async () => {
    const dir = setup();
    const head = sh("git rev-parse HEAD");
    const ready = resolve(dir, "ready");
    const child = spawn("bun", [import.meta.path, process.cwd(), dir], { env: { ...process.env, HANG: ready }, stdio: "inherit" });
    for (let i = 0; i < 600 && !existsSync(ready); i++) Bun.sleepSync(100);
    assert(existsSync(ready), "the review never started");
    child.kill("SIGTERM");
    await new Promise((r) => child.on("exit", r));
    assert(sh("git rev-parse HEAD") === head, sh("git log --oneline"));
  }],
];

function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
if (process.env.HANG) {
  // The child of the SIGTERM test.
  process.chdir(process.argv[2]);
  checks = ["bun one.cleanup-1.check.js"];
  hang = process.env.HANG;
  await main([process.argv[3]]);
} else {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log("pass", name);
    } catch (e) {
      failed++;
      console.log("FAIL", name, String(e));
    }
  }
  process.exit(failed ? 1 : 0);
}
