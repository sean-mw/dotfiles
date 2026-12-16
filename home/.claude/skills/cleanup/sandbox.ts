import type { z } from "zod@4.6.7";

export class GitError extends Error {}
/** Every call runs in the caller's checkout, the process cwd, unless given a cwd. */
export type Sandbox = {
  /** The caller's checkout is unchanged afterwards, even if fn throws. Commits made inside the worktree outlive it. */
  withWorktree<T>(base: string, fn: (dir: string) => Promise<T>, opts?: { setup?: string }): Promise<T>;
  /** out is the last 20 lines of stdout and stderr. */
  sh(cmd: string, cwd: string): { ok: boolean; out: string };
  /** Throws GitError on a non-zero exit. */
  git(cwd: string, ...args: string[]): string;
  /** Runs one agent and returns its answer, shaped by schema. deny blocks a tool call even when settings would allow it. Throws AgentError. */
  ask<S extends z.ZodType>(schema: S, prompt: string, opts: {
    cwd: string;
    readOnly?: boolean;
    deny?: (tool: string, input: unknown) => string | null; // reason, or null to allow
  }): Promise<z.infer<S> | "timeout">;
};
