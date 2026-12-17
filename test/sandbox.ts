import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { GitError, type Sandbox } from "../home/.claude/skills/cleanup/sandbox.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { assert, checkout, type Case, repo, run, sh, throws } from "./harness.ts";

export const sandboxContract = (make: () => Sandbox): Case[] => [
  ["withWorktree leaves the caller's checkout unchanged, even if fn throws", async () => {
    repo();
    sh("echo dirty >> a.txt && echo new > c.txt");
    const before = checkout();
    await throws(() => make().withWorktree("HEAD", async (dir) => {
      sh("echo x > a.txt && git commit -qam x", dir);
      throw new Error("boom");
    }));
    assert(checkout() === before, checkout());
  }],
  ["commits made inside the worktree outlive it", async () => {
    repo();
    const sha = await make().withWorktree("HEAD", async (dir) => sh("echo x > a.txt && git commit -qam x && git rev-parse HEAD", dir));
    assert(sh(`git show ${sha}:a.txt`) === "x");
  }],
  ["withWorktree runs setup before fn, and a failing setup throws and leaves the checkout unchanged", async () => {
    repo();
    const before = checkout();
    assert(await make().withWorktree("HEAD", async (dir) => existsSync(resolve(dir, ".ready")), { setup: "touch .ready" }));
    await throws(() => make().withWorktree("HEAD", async () => {}, { setup: "false" }));
    assert(checkout() === before, checkout());
  }],
  ["sh gives ok and the last 20 lines of output", async () => {
    const sb = make();
    const r = sb.sh("seq 30; exit 1", ".");
    assert(!r.ok && r.out === Array.from({ length: 20 }, (_, i) => i + 11).join("\n"), r.out);
  }],
  ["git throws GitError on a non-zero exit", async () => {
    repo();
    await throws(async () => make().git(".", "rev-parse", "nope"), GitError);
  }],
];

if (import.meta.main) await run(sandboxContract(() => fakeSandbox()));
