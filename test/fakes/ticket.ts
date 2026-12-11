// A ticket whose agent makes one scripted attempt, behind the real gate.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Ticket, TicketResult } from "../../home/.claude/skills/cleanup/contracts.ts";
import { fakeSandbox } from "./sandbox.ts";

// What the agent does: write files, stop with a proposal, or crash.
export type AgentDoes = { files: Record<string, string>; concerns?: string[] } | { stop: string } | Error;

export function fakeTicket(script: AgentDoes[], sb = fakeSandbox()) {
  const calls: Ticket[] = [];
  const runTicket = async (t: Ticket): Promise<TicketResult> => {
    calls.push(t);
    const does = script.shift()!;
    if (does instanceof Error) throw does;
    if ("stop" in does) return { status: "stop", proposal: does.stop };
    const tests = [...(t.test ?? "").matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]);
    const under = (f: string, ps: string[] = []) => ps.some((p) => f === p || f.startsWith(`${p.replace(/\/$/, "")}/`));
    const outside = Object.keys(does.files).filter((f) => !under(f, t.scope) || under(f, t.deny) || tests.includes(f));
    if (outside.length) return { status: "fail", reasons: [`edits outside scope: ${outside.join(", ")}`] };
    return sb.withWorktree(t.base, async (dir) => {
      if (t.test) {
        writeFileSync(resolve(dir, ".test.patch"), t.test);
        sb.git(dir, "apply", ".test.patch");
        sb.sh("rm .test.patch", dir);
      }
      for (const [f, body] of Object.entries(does.files)) {
        mkdirSync(dirname(resolve(dir, f)), { recursive: true });
        writeFileSync(resolve(dir, f), body);
      }
      const gate = [t.check, t.suite].map((c) => sb.sh(c, dir)).find((r) => !r.ok);
      if (gate) return { status: "fail", reasons: [gate.out] };
      sb.git(dir, "add", "-A");
      sb.git(dir, "commit", "-qm", t.title);
      return { status: "pass", sha: sb.git(dir, "rev-parse", "HEAD"), concerns: does.concerns ?? [] };
    });
  };
  return Object.assign(runTicket, { calls });
}
