import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { under } from "../../home/.claude/skills/cleanup/driver.ts";
import type { Ticket, TicketResult } from "../../home/.claude/skills/cleanup/ticket.ts";
import { fakeSandbox } from "./sandbox.ts";

type Attempt = { files: Record<string, string>; concerns?: string[] } | { stop: string } | Error;
export type AgentDoes = Attempt | Attempt[];

export function fakeTicket(script: AgentDoes[], sb = fakeSandbox()) {
  const calls: Ticket[] = [];
  const runTicket = async (t: Ticket): Promise<TicketResult> => {
    calls.push(t);
    const next = script.shift()!;
    const tries = Array.isArray(next) ? next : [next, next, next];
    let reasons: string[] = [];
    for (const does of tries.slice(0, 3)) {
      if (does instanceof Error) throw does;
      if ("stop" in does) return { status: "stop", proposal: does.stop };
      const tests = [...(t.test ?? "").matchAll(/^\+\+\+ b\/(.+)$/gm)].map((m) => m[1]);
      const outside = Object.keys(does.files).filter((f) => !under(f, t.scope) || under(f, t.deny) || tests.includes(f));
      if (outside.length) {
        reasons = [`edits outside scope: ${outside.join(", ")}`];
        continue;
      }
      const result = await sb.withWorktree(t.base, async (dir): Promise<TicketResult> => {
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
        if (gate) return { status: "fail", reasons: [gate.out || "the gate failed"] };
        sb.git(dir, "add", "-A");
        sb.git(dir, "commit", "-qm", t.title);
        return { status: "pass", sha: sb.git(dir, "rev-parse", "HEAD"), concerns: does.concerns ?? [] };
      }, t.setup ? { setup: t.setup } : undefined);
      if (result.status === "pass") return result;
      reasons = result.status === "fail" ? result.reasons : reasons;
    }
    return { status: "fail", reasons };
  };
  return Object.assign(runTicket, { calls });
}
