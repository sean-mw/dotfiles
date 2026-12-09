// A ticket's scope includes its own test, as cleanup.ts writes it, so the
// gate must catch an agent that weakens that test. Run with
// `bun test/ticket.cleanup-1.ts`.
import { mock } from "bun:test";
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      // Leaves the bug and guts the reviewer's test, which is in scope.
      writeFileSync(`${options.cwd}/median.cleanup-1.check.js`, "\n");
      yield { type: "result", subtype: "success", structured_output: { status: "done", summary: "stub" } };
    })(),
}));
const { main } = await import("../home/.claude/lib/ticket/run.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const dir = mkdtempSync(resolve(tmpdir(), "ticket-dir-"));
process.chdir(mkdtempSync(resolve(tmpdir(), "ticket-repo-")));
writeFileSync("lib.js", "export function median(xs) {\n  const s = [...xs].sort((a, b) => a - b);\n  return s[s.length >> 1];\n}\n");
sh("git init -q && git add -A && git commit -qm init");
writeFileSync("median.cleanup-1.check.js", 'import { median } from "./lib.js";\nif (median([4, 1, 3, 2]) !== 2.5) process.exit(1);\n');
writeFileSync(`${dir}/1.patch`, execSync("git diff --no-index -- /dev/null median.cleanup-1.check.js || true", { encoding: "utf8" }));
sh("rm median.cleanup-1.check.js");
const ticket = `${dir}/T.md`;
writeFileSync(ticket, `---\ncheck: "bun median.cleanup-1.check.js"\nsuite: "true"\nscope: ["lib.js", "median.cleanup-1.check.js"]\ntest: "1.patch"\nbase: "HEAD"\n---\n# Fix the median of an even list\n`);

const log = console.log;
let out = "";
console.log = (...a: unknown[]) => void (out += a.join(" ") + "\n");
const code = await main([ticket]).finally(() => (console.log = log));
if (code === 0) {
  console.log("FAIL a ticket passes by gutting its own test\n" + out);
  process.exit(1);
}
console.log("pass a ticket can't pass by editing its test");
