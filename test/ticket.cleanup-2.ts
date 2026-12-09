// The gate's commit is internal to the worktree, so the user's commit hooks
// must not decide it. Run with `bun test/ticket.cleanup-2.ts`.
import { mock } from "bun:test";
import { execSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const BUG = "return s[s.length >> 1];";
const FIX = "const m = s.length >> 1;\n  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;";
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      writeFileSync(`${options.cwd}/lib.js`, readFileSync(`${options.cwd}/lib.js`, "utf8").replace(BUG, FIX));
      yield { type: "result", subtype: "success", structured_output: { status: "done", summary: "stub" } };
    })(),
}));
const { main } = await import("../home/.claude/lib/ticket/run.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const dir = mkdtempSync(resolve(tmpdir(), "ticket-dir-"));
process.chdir(mkdtempSync(resolve(tmpdir(), "ticket-repo-")));
writeFileSync("lib.js", `export function median(xs) {\n  const s = [...xs].sort((a, b) => a - b);\n  ${BUG}\n}\n`);
sh("git init -q && git add -A && git commit -qm 'feat: init'");
// A project's conventional-commit hook, which the ticket's title doesn't follow.
writeFileSync(".git/hooks/commit-msg", "#!/bin/sh\ngrep -qE '^(feat|fix): ' \"$1\"\n");
chmodSync(".git/hooks/commit-msg", 0o755);
writeFileSync("median.check.js", 'import { median } from "./lib.js";\nif (median([4, 1, 3, 2]) !== 2.5) process.exit(1);\n');
writeFileSync(`${dir}/median.patch`, execSync("git diff --no-index -- /dev/null median.check.js || true", { encoding: "utf8" }));
sh("rm median.check.js");
const ticket = `${dir}/T.md`;
writeFileSync(ticket, `---\ncheck: "bun median.check.js"\nsuite: "true"\nscope: ["lib.js"]\ntest: "median.patch"\nbase: "HEAD"\n---\n# Fix the median of an even list\n`);

const log = console.log;
let out = "";
console.log = (...a: unknown[]) => void (out += a.join(" ") + "\n");
const code = await main([ticket]).catch((e) => (out += String(e), 4)).finally(() => (console.log = log));
if (code !== 0) {
  console.log(`FAIL a commit hook loses a passing fix, exit ${code}\n${out}`);
  process.exit(1);
}
console.log("pass the gate commits past the project's hooks");
