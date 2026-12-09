// Tests for home/.claude/lib/ticket/run.ts, with a stand-in agent. Run with
// `bun test/ticket.ts`. Not `bun test`, which won't install pinned imports.
import { mock } from "bun:test";
import { execSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const FIX = "const m = s.length >> 1;\n  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;";
const BUG = "return s[s.length >> 1];";
let act: (options: any) => unknown = () => {};
let calls = 0;
let status = "done";
let subtype = "success";
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      calls++;
      await act(options);
      yield { type: "result", subtype, session_id: `stub-${calls}`, structured_output: { status, summary: "stub" } };
    })(),
}));
const { main } = await import("../home/.claude/lib/ticket/run.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const fix = (wt: string) => writeFileSync(`${wt}/lib.js`, readFileSync(`${wt}/lib.js`, "utf8").replace(BUG, FIX));
// Everything about the caller's checkout that run.ts must leave alone.
const checkout = () => sh("git rev-parse HEAD && git ls-files -s && git status --porcelain --untracked-files=all && git diff");
let ticket = "";
let before = "";
const runs = () => [...readFileSync(ticket, "utf8").matchAll(/\((\w+)\)$/gm)].map((m) => m[1]);
const edit = (from: RegExp, to: string) => writeFileSync(ticket, readFileSync(ticket, "utf8").replace(from, to));

// A repo with a median bug, a ticket for it, and the reviewer's test as a
// patch. The caller's checkout has staged, unstaged and untracked changes.
function setup() {
  const repo = mkdtempSync(resolve(tmpdir(), "ticket-repo-"));
  const dir = mkdtempSync(resolve(tmpdir(), "ticket-dir-"));
  process.chdir(repo);
  writeFileSync("lib.js", `export function median(xs) {\n  const s = [...xs].sort((a, b) => a - b);\n  ${BUG}\n}\n`);
  writeFileSync(".gitignore", "deps/\n");
  writeFileSync("snapshot.txt", "old\n");
  symlinkSync("lib.js", "link.js");
  symlinkSync(dir, "out");
  sh("git init -q && git add -A && git commit -qm init");
  writeFileSync("median.check.js", 'import { median } from "./lib.js";\nif (median([4, 1, 3, 2]) !== 2.5) process.exit(1);\n');
  writeFileSync(`${dir}/median.patch`, execSync("git diff --no-index -- /dev/null median.check.js || true", { encoding: "utf8" }));
  sh("rm median.check.js");
  writeFileSync(".gitignore", "deps/\nstaged\n");
  sh("git add .gitignore");
  appendFileSync("lib.js", "// unstaged\n");
  writeFileSync("untracked.js", "x\n");
  ticket = `${dir}/T.md`;
  const suite = "echo log > suite.log; for f in *.check.js; do bun $f || exit 1; done; ! grep -q lint-bad lib.js";
  writeFileSync(ticket, `---\ncheck: bun median.check.js\nsuite: "${suite}"\nscope: [lib.js]\ntest: median.patch # the reviewer's test\nbase: HEAD\nsetup: echo x >> ${dir}/setup.log\n---\n# Fix the median of an even list\n`);
  calls = 0;
  status = "done";
  subtype = "success";
  act = () => {};
  before = checkout();
}
// main(), with what it printed and the worktree it used.
async function run(...args: string[]) {
  let out = "";
  const log = console.log;
  console.log = (...a: unknown[]) => void (out += a.join(" ") + "\n");
  try {
    const code = await main(args);
    return { code, out, wt: out.match(/^worktree (.+)$/m)?.[1] ?? "" };
  } catch (e) {
    throw Object.assign(e as Error, { out });
  } finally {
    console.log = log;
  }
}
const throws = (p: Promise<unknown>) => p.then(() => false, () => true);

const tests: [string, () => Promise<void>][] = [
  ["an attempt that changes nothing is rejected as such, even with a test patch", async () => {
    setup();
    assert((await run(ticket)).code === 1);
    const first = readFileSync(ticket.replace(/\.md$/, ".run-1.md"), "utf8");
    assert(first.includes("Nothing in scope changed."), first);
  }],
];

function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    assert(checkout() === before, "the caller's checkout changed");
    console.log("pass", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, String(e));
  }
}
process.exit(failed ? 1 : 0);
