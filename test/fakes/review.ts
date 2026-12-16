// A review whose reviewer says scripted things, behind the real proof checks.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { MARKED, type Problem, type Proven, type Review, type Unproven } from "../../home/.claude/skills/cleanup/review.ts";
import { fakeSandbox } from "./sandbox.ts";

// A claim the reviewer would prove with the given test file and check.
export type Claim = Problem & { fix: string; check: string; test: { path: string; body: string }; preexisting?: boolean };
export type Said = { proven?: Claim[]; unproven?: Unproven[] } | Error;

export function fakeReview(script: Said[], sb = fakeSandbox()) {
  const calls: Parameters<Review>[0][] = [];
  const review: Review = async (opts) => {
    calls.push(structuredClone(opts));
    const said = script.shift()!;
    if (said instanceof Error) throw said;
    const proven: Proven[] = [];
    const unproven = [...(said.unproven ?? [])];
    await sb.withWorktree("HEAD", async (dir) => {
      for (const { test, preexisting, ...c } of said.proven ?? []) {
        const path = resolve(dir, test.path);
        const why = preexisting ? "predates the branch" : !MARKED.test(test.path) || existsSync(path) ? "a test must add a new marked file" : null;
        if (why) {
          unproven.push({ ...c, reason: why, ...(preexisting && { preexisting }) });
          continue;
        }
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, test.body);
        sb.git(dir, "add", test.path);
        const patch = `${sb.git(dir, "diff", "--cached", "--binary")}\n`;
        const failsNow = !sb.sh(c.check, dir).ok;
        sb.git(dir, "rm", "-qf", test.path);
        if (failsNow) proven.push({ ...c, test: patch });
      }
    });
    appendFileSync(opts.log, `${JSON.stringify({ base: opts.base, proven: proven.length, unproven: unproven.length })}\n`);
    return { proven, unproven };
  };
  return Object.assign(review, { calls });
}
