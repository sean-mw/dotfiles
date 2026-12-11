// Glue test for driver.ts: start makes its new DIR, as the CLI's start did.
// Run with `bun test/driver.cleanup-2.ts`.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { drive } from "../home/.claude/skills/cleanup/driver.ts";
import { fakeReview } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { fakeTicket } from "./fakes/ticket.ts";
import { assert, repo, run, sh, tmp } from "./harness.ts";

await run([
  ["start in a new DIR that doesn't exist yet pauses and saves state.json", async () => {
    repo();
    const sb = fakeSandbox();
    const deps = { git: (...a: string[]) => sb.git(".", ...a), sh: (c: string) => sb.sh(c, "."), review: fakeReview([{}]), runTicket: fakeTicket([]) };
    const dir = resolve(tmp("run"), "new");
    const opts = { suite: "true", tier: "normal" as const, passes: 3, base: sh("git rev-parse HEAD"), protected: [], log: resolve(tmp("log"), "log.jsonl") };
    const need = await drive(dir, deps, { start: opts });
    assert(need.kind === "step" && existsSync(resolve(dir, "state.json")), need.kind);
  }],
]);
