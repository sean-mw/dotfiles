// Real git and sh in throwaway worktrees, with ask scripted.
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { GitError, type Sandbox } from "../../home/.claude/skills/cleanup/contracts.ts";
import { tmp } from "../harness.ts";

// Each ask takes the next answer: a value, "timeout", or an Error to throw.
export function fakeSandbox(answers: unknown[] = []): Sandbox {
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (r.status !== 0) throw new GitError(`git ${args.join(" ")}: ${r.stderr.trim()}`);
    return r.stdout.trim();
  };
  const sh = (cmd: string, cwd: string) => {
    const r = spawnSync("sh", ["-c", cmd], { cwd, encoding: "utf8" });
    return { ok: r.status === 0, out: `${r.stdout}${r.stderr}`.trimEnd().split("\n").slice(-20).join("\n") };
  };
  return {
    git,
    sh,
    async withWorktree(base, fn, opts) {
      const dir = realpathSync(tmp("fake-wt"));
      git(".", "worktree", "add", "-q", "--detach", dir, base);
      try {
        if (opts?.setup && !sh(opts.setup, dir).ok) throw new Error("setup failed");
        return await fn(dir);
      } finally {
        git(".", "worktree", "remove", "--force", dir);
      }
    },
    async ask(schema) {
      const a = answers.shift();
      if (a instanceof Error) throw a;
      return a === "timeout" ? a : schema.parse(a);
    },
  };
}
