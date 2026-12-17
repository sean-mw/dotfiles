import type { z } from "zod";

export class GitError extends Error {}
export type Sandbox = {
  withWorktree<T>(base: string, fn: (dir: string) => Promise<T>, opts?: { setup?: string }): Promise<T>;
  sh(cmd: string, cwd: string): { ok: boolean; out: string };
  git(cwd: string, ...args: string[]): string;
  /** deny blocks a tool call even when settings would allow it. */
  ask<S extends z.ZodType>(schema: S, prompt: string, opts: {
    cwd: string;
    readOnly?: boolean;
    deny?: (tool: string, input: unknown) => string | null;
  }): Promise<z.infer<S> | "timeout">;
};

const notBuilt = (): never => {
  throw new Error("not built");
};
export const sandbox: Sandbox = { withWorktree: notBuilt, sh: notBuilt, git: notBuilt, ask: notBuilt };
