// Shared by the skeleton's tests: a temp repo and a tiny case runner.
import { execSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" });
export const sh = (cmd: string, cwd = ".") => execSync(cmd, { cwd, encoding: "utf8" }).trim();
export const tmp = (name: string) => mkdtempSync(resolve(tmpdir(), `${name}-`));

// A new repo with one commit, made the cwd.
export function repo(files: Record<string, string> = { "a.txt": "bug\n", "b.txt": "bug\n" }) {
  process.chdir(tmp("skeleton-repo"));
  for (const [f, body] of Object.entries(files)) writeFileSync(f, body);
  sh("git init -q -b main && git add -A && git commit -qm init");
  return process.cwd();
}
// Everything about the caller's checkout a module must leave alone.
export const checkout = () => sh("git rev-parse HEAD && git status --porcelain --untracked-files=all && git diff && git worktree list");

export function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
export async function throws(fn: () => Promise<unknown>, type: Function = Error) {
  try {
    await fn();
  } catch (e) {
    return assert(e instanceof type, `threw ${e}`);
  }
  throw new Error("expected a throw");
}
export async function run(cases: [string, () => Promise<void>][]) {
  let failed = 0;
  for (const [name, fn] of cases) {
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
