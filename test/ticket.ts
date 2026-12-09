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
  ["a pass commits only the scope and test paths, on base, past the project's hooks", async () => {
    setup();
    writeFileSync(".git/hooks/commit-msg", "#!/bin/sh\nexit 1\n");
    chmodSync(".git/hooks/commit-msg", 0o755);
    act = ({ cwd }) => {
      fix(cwd);
      writeFileSync(`${cwd}/other.js`, "from an allowed command\n");
    };
    const { code, out } = await run(ticket);
    assert(code === 0, out);
    const sha = out.match(/^PASS (\w+)$/m)![1];
    assert(sh(`git rev-parse ${sha}^`) === sh("git rev-parse HEAD"), "the parent is base");
    assert(sh(`git show --name-only --format=%s ${sha}`) === "Fix the median of an even list\n\nlib.js\nmedian.check.js", sh(`git show --stat ${sha}`));
    assert(readFileSync(ticket, "utf8").includes("# the reviewer's test"), "the comment survives");
  }],
  ["an attempt that changes nothing is rejected as such, even with a test patch", async () => {
    setup();
    assert((await run(ticket)).code === 1);
    const first = readFileSync(ticket.replace(/\.md$/, ".run-1.md"), "utf8");
    assert(first.includes("Nothing in scope changed."), first);
  }],
  ["a pass can't depend on files written outside scope", async () => {
    setup();
    edit(/^check: .*$/m, "check: test -f needed && bun median.check.js");
    act = ({ cwd }) => {
      fix(cwd);
      writeFileSync(`${cwd}/needed`, "from an allowed command\n");
    };
    assert((await run(ticket)).code === 1 && runs().join() === "rejected,rejected,rejected", runs().join());
  }],
  ["a pass can't depend on a tracked file changed outside scope", async () => {
    setup();
    edit(/^check: .*$/m, "check: grep -q new snapshot.txt && bun median.check.js");
    act = ({ cwd }) => {
      fix(cwd);
      writeFileSync(`${cwd}/snapshot.txt`, "new\n");
    };
    assert((await run(ticket)).code === 1 && runs().join() === "rejected,rejected,rejected", runs().join());
  }],
  ["an attempt that edits its test is rejected, even with the test in scope", async () => {
    setup();
    edit(/^scope: .*$/m, "scope: [lib.js, median.check.js]");
    act = ({ cwd }) => writeFileSync(`${cwd}/median.check.js`, "\n");
    assert((await run(ticket)).code === 1 && runs().join() === "rejected,rejected,rejected", runs().join());
  }],
  ["an agent that runs out of time is a failed attempt", async () => {
    setup();
    edit(/^base: /m, "minutes: 0.001\nbase: ");
    act = ({ abortController }) => new Promise((_, reject) => abortController.signal.addEventListener("abort", () => reject(new Error("aborted"))));
    assert((await run(ticket)).code === 1 && runs().join() === "timeout,timeout,timeout", runs().join());
  }],
  ["each attempt starts from base plus the test", async () => {
    setup();
    act = ({ cwd }) => {
      if (calls === 1) return writeFileSync(`${cwd}/stray.js`, "x\n"), appendFileSync(`${cwd}/lib.js`, "// hack\n");
      assert(!existsSync(`${cwd}/stray.js`) && !readFileSync(`${cwd}/lib.js`, "utf8").includes("hack") && existsSync(`${cwd}/median.check.js`));
      fix(cwd);
    };
    assert((await run(ticket)).code === 0);
    assert(runs().join() === "rejected,pass", runs().join());
  }],
  ["a stop isn't retried", async () => {
    setup();
    status = "stop";
    assert((await run(ticket)).code === 3 && calls === 1);
  }],
  ["three rejections fail", async () => {
    setup();
    act = ({ cwd }) => {
      fix(cwd);
      appendFileSync(`${cwd}/lib.js`, "// lint-bad\n");
    };
    assert((await run(ticket)).code === 1 && runs().join() === "rejected,rejected,rejected");
  }],
  ["the hook allows edits only in scope, resolved through symlinks", async () => {
    setup();
    edit(/^scope: .*$/m, "scope: [link.js, out, 'src/*.js']");
    let decisions: unknown[] = [];
    act = async ({ cwd, hooks }) => {
      for (const f of ["lib.js", "src/a.js", "src/b/c.js", "other.js", "out/T.md", ticket])
        decisions.push((await hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: resolve(cwd, f) }, transcript_path: "" })).hookSpecificOutput?.permissionDecision ?? "allow");
    };
    status = "stop";
    assert((await run(ticket)).code === 3);
    assert(decisions.join() === "allow,allow,deny,deny,deny,deny", decisions.join());
  }],
  ["a reused worktree is cleaned but keeps ignored folders and skips setup", async () => {
    setup();
    status = "stop";
    const { wt } = await run(ticket);
    mkdirSync(`${wt}/deps`);
    writeFileSync(`${wt}/deps/warm`, "x\n");
    writeFileSync(`${wt}/stray.js`, "x\n");
    appendFileSync(`${wt}/lib.js`, "// stray\n");
    let seen = "";
    act = ({ cwd }) => (seen = [existsSync(`${cwd}/deps/warm`), existsSync(`${cwd}/stray.js`), readFileSync(`${cwd}/lib.js`, "utf8").includes("stray")].join());
    assert((await run("--worktree", wt, ticket)).wt === wt);
    assert(seen === "true,false,false", seen);
    assert(readFileSync(resolve(ticket, "../setup.log"), "utf8") === "x\n", "setup ran once");
  }],
  ["a failed setup removes its worktree and offers none for reuse", async () => {
    setup();
    edit(/^setup: .*$/m, "setup: exit 1");
    const { out } = await run(ticket).catch((e) => e);
    assert(!out.includes("worktree") && calls === 0 && sh("git worktree list").split("\n").length === 1, out);
  }],
  ["--worktree refuses the caller's own checkout", async () => {
    setup();
    assert(await throws(run("--worktree", ".", ticket)) && calls === 0);
  }],
  ["--clean removes the worktree", async () => {
    setup();
    status = "stop";
    const { wt } = await run(ticket);
    assert((await run("--clean", wt)).code === 0);
    assert(!existsSync(wt) && !sh("git worktree list").includes(wt));
  }],
  ["a test that doesn't apply fails before the agent runs", async () => {
    setup();
    sh(`git apply ${resolve(ticket, "../median.patch")} && git add median.check.js && git commit -qm test`);
    before = checkout();
    assert(await throws(run(ticket)) && calls === 0);
  }],
  ["an attempt that ends in an SDK error is still linked in runs:", async () => {
    setup();
    subtype = "error_max_turns";
    assert(await throws(run(ticket)));
    assert(runs().join() === "error", readFileSync(ticket, "utf8"));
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
