// A ticket whose setup failed leaves a worktree without dependencies, so a
// later ticket must not run in it unset. Drives cleanup.ts with the real
// run.ts and a stand-in agent. Run with `bun test/cleanup.cleanup-9.ts`.
import { execSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const { main } = await import("../home/.claude/skills/cleanup/cleanup.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const tmp = mkdtempSync(resolve(tmpdir(), "cleanup-"));
const exe = (name: string, body: string) => {
  const path = resolve(tmp, name);
  writeFileSync(path, body);
  chmodSync(path, 0o755);
  return path;
};
const seen = resolve(tmp, "seen.log");
writeFileSync(seen, "");
// The real run.ts, with an agent that notes whether setup's deps are there and stops.
process.env.CLEANUP_RUN = exe("run.ts", `#!/usr/bin/env bun
import { mock } from "bun:test";
import { appendFileSync, existsSync } from "node:fs";
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }) => (async function* () {
    appendFileSync(${JSON.stringify(seen)}, existsSync(options.cwd + "/deps/ready") + "\\n");
    yield { type: "result", subtype: "success", structured_output: { status: "stop", summary: "stub" } };
  })(),
}));
const { main } = await import(${JSON.stringify(resolve(import.meta.dir, "../home/.claude/lib/ticket/run.ts"))});
process.exit(await main(process.argv.slice(2)).catch((e) => (console.error(String(e)), 4)));
`);
// Two proven findings, each with a real test patch.
const patch = (n: number) => {
  const path = resolve(tmp, `${n}.patch`);
  writeFileSync(path, `diff --git a/f${n}.cleanup-${n}.check.js b/f${n}.cleanup-${n}.check.js\nnew file mode 100644\n--- /dev/null\n+++ b/f${n}.cleanup-${n}.check.js\n@@ -0,0 +1 @@\n+process.exit(1);\n`);
  return { file: "a.js", line: n, summary: `bug ${n}`, fix: `Fix ${n}.`, check: `bun f${n}.cleanup-${n}.check.js`, test: path };
};
process.env.CLEANUP_REVIEW = exe("review", `#!/bin/sh\necho '${JSON.stringify({ findings: [patch(1), patch(2)], unproven: [], design: [] })}'\n`);
process.chdir(mkdtempSync(resolve(tmpdir(), "cleanup-repo-")));
writeFileSync("a.js", "1\n");
writeFileSync(".gitignore", "deps/\n");
sh("git init -q -b main && git add -A && git commit -qm init");

// A setup that fails once, as a flaky install does, then succeeds.
const tried = resolve(tmp, "tried");
const setup = `if [ -e ${tried} ]; then mkdir -p deps && touch deps/ready; else touch ${tried}; exit 1; fi`;
const dir = resolve(tmp, "state");
let out = "";
const log = console.log;
console.log = console.error = (...a: unknown[]) => void (out += a.join(" "));
const code = (await main(["start", dir, "--suite", "true", "--no-simplify", "--setup", setup])) || (await main(["next", dir]));
console.log = log;
const runs = readFileSync(seen, "utf8").trim();
if (code !== 0 || !existsSync(tried) || runs !== "true") {
  console.log(`FAIL a ticket runs in the worktree whose setup failed. deps seen by the agent: [${runs}] exit ${code}: ${out.slice(0, 400)}`);
  process.exit(1);
}
console.log("pass a ticket after a failed setup gets a set-up worktree");
