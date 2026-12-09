// A prover commit that changes nothing, say one made with --allow-empty, must
// not sink the pass's other findings. Run with `bun test/review.cleanup-6.ts`.
import { mock } from "bun:test";
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      if (!options.outputFormat.schema.properties.proofs) {
        const findings = [1, 2].map((line) => ({ file: "a.js", line, summary: `bug ${line}`, fix: "f" }));
        yield { type: "result", subtype: "success", structured_output: { findings, design: [] } };
        return;
      }
      writeFileSync(resolve(options.cwd, "f1.cleanup-1.check.js"), "process.exit(1);\n");
      sh("git add -A && git commit -q --no-verify -m 'bun f1.cleanup-1.check.js'", options.cwd);
      sh("git commit -q --no-verify --allow-empty -m 'bun f2.cleanup-2.check.js'", options.cwd);
      yield { type: "result", subtype: "success", structured_output: { proofs: [{ id: 1, check: "bun f1.cleanup-1.check.js" }, { id: 2, check: "bun f2.cleanup-2.check.js" }] } };
    })(),
}));
const { main } = await import("../home/.claude/skills/cleanup/review.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
process.chdir(mkdtempSync(resolve(tmpdir(), "review-repo-")));
writeFileSync("a.js", "1\n");
sh("git init -q -b main && git add -A && git commit -qm init");
const dir = mkdtempSync(resolve(tmpdir(), "review-dir-"));

let out = "";
const log = console.log;
console.log = (...a: unknown[]) => void (out += a.join(" "));
let r: { findings: { summary: string }[]; unproven: { summary: string }[] } | undefined;
let err = "";
try {
  await main([dir, "--reviewers", "1"]);
  r = JSON.parse(out);
} catch (e) {
  err = String(e);
} finally {
  console.log = log;
}
if (r?.findings.map((f) => f.summary).join() !== "bug 1" || r.unproven.map((u) => u.summary).join() !== "bug 2") {
  console.log(`FAIL an empty prover commit loses the pass: ${err || JSON.stringify(r)}`);
  process.exit(1);
}
console.log("pass an empty prover commit leaves its finding unproven");
