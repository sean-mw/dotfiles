// Glue test for driver.ts: a renamed protected file is a protected edit.
// Run with `bun test/driver.cleanup-1.ts`.
import { resolve } from "node:path";
import type { Need } from "../home/.claude/skills/cleanup/contracts.ts";
import { cleanup, Rejected } from "../home/.claude/skills/cleanup/driver.ts";
import { fakeReview } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { fakeTicket } from "./fakes/ticket.ts";
import { repo, run, sh, throws, tmp } from "./harness.ts";

await run([
  ["a triage fix that renames a protected file is rejected", async () => {
    repo();
    const sb = fakeSandbox();
    const author = async (need: Need): Promise<any> => {
      if (need.kind !== "triage") return {};
      sh("git mv b.txt z.txt");
      return { items: [{ id: 0, action: "fix", reason: "b.txt:1 rename" }] };
    };
    const opts = { suite: "true", tier: "normal" as const, passes: 1, base: sh("git rev-parse HEAD"), protected: ["b.txt"], log: resolve(tmp("log"), "log.jsonl") };
    const deps = { git: (...a: string[]) => sb.git(".", ...a), sh: (c: string) => sb.sh(c, "."), review: fakeReview([{ unproven: [{ file: "b.txt", line: 1, summary: "note", reason: "no test" }] }]), runTicket: fakeTicket([]) };
    await throws(() => cleanup(opts, { ...deps, author: author as any }), Rejected);
  }],
]);
