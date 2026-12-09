// A project's own file whose name happens to look marked isn't a cleanup
// test, so the fold step must leave it alone. Run with
// `bun test/cleanup.cleanup-4.ts`.
import { execSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const { main } = await import("../home/.claude/skills/cleanup/cleanup.ts");

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
const tmp = mkdtempSync(resolve(tmpdir(), "cleanup-"));
// A review that finds nothing.
process.env.CLEANUP_REVIEW = resolve(tmp, "review");
writeFileSync(process.env.CLEANUP_REVIEW, `#!/bin/sh\necho '{"findings":[],"unproven":[],"design":[]}'\n`);
chmodSync(process.env.CLEANUP_REVIEW, 0o755);
process.chdir(mkdtempSync(resolve(tmpdir(), "cleanup-repo-")));
mkdirSync("migrations");
writeFileSync("migrations/0003_cleanup_1.py", "pass\n");
sh("git init -q -b main && git add -A && git commit -qm init");

const dir = resolve(tmp, "run");
let out = "";
const log = console.log;
console.log = console.error = (...a: unknown[]) => void (out += a.join(" "));
const code = await main(["start", dir, "--suite", "true", "--no-simplify"]) || await main(["next", dir]);
console.log = log;
const kind = code === 0 ? JSON.parse(out).kind : `exit ${code}`;
if (kind !== "done") {
  console.log(`FAIL a project file named like a cleanup test is asked to be folded: ${out}`);
  process.exit(1);
}
console.log("pass the project's own files aren't folded");
