// Run from a package directory of a monorepo, cleanup.ts commits the whole
// repo, so it must also find marked tests outside that directory. Run with
// `bun test/cleanup.cleanup-7.ts`.
import { execSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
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
// One proven finding whose test sits at the repo root.
writeFileSync(resolve(tmp, "1.patch"), "+++ b/a.cleanup-1.test.js\n");
const finding = { file: "a.js", line: 1, summary: "bug", fix: "Fix a.", check: "true", test: resolve(tmp, "1.patch") };
process.env.CLEANUP_REVIEW = exe("review", `#!/bin/sh\necho '${JSON.stringify({ findings: [finding], unproven: [], design: [] })}'\n`);
// Like run.ts: a fresh worktree on HEAD, and a PASS commit with the fix and its test.
process.env.CLEANUP_RUN = exe("run", `#!/bin/sh
[ "$1" = --clean ] && exec git worktree remove --force "$2"
wt=$(mktemp -d /tmp/cleanup-wt-XXXXXX)
git worktree add -q --detach "$wt" HEAD
echo "worktree $wt"
cd "$wt" && echo 2 > a.js && echo test > a.cleanup-1.test.js && git add -A && git commit -qm fix
echo "PASS $(git rev-parse HEAD)"
`);
process.chdir(mkdtempSync(resolve(tmpdir(), "cleanup-repo-")));
writeFileSync("a.js", "1\n");
mkdirSync("packages/app", { recursive: true });
writeFileSync("packages/app/index.js", "x\n");
sh("git init -q -b main && git add -A && git commit -qm init");
process.chdir("packages/app");

const dir = resolve(tmp, "state");
let out = "";
const log = console.log;
console.log = console.error = (...a: unknown[]) => void (out += a.join(" "));
const kind = async (args: string[]) => {
  out = "";
  const code = await main(args);
  return code === 0 && out ? JSON.parse(out).kind : `exit ${code}: ${out}`;
};
const steps = [await kind(["start", dir, "--suite", "true", "--no-simplify", "--passes", "1"]), await kind(["next", dir])];
if (steps[1] === "fit") steps.push(await kind(["answer", dir, '{"action":"accept","reason":"fits"}']));
console.log = log;
if (steps.at(-1) !== "fold") {
  console.log(`FAIL the marked test at the repo root isn't folded: ${steps.join(" -> ")}, committed: ${sh("git ls-files -- :/")}`);
  process.exit(1);
}
console.log("pass marked tests anywhere in the repo are folded");
