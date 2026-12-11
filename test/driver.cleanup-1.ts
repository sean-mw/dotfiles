// A run DIR inside the repo must not end up committed. Run with `bun test/driver.cleanup-1.ts`.
import { resolve } from "node:path";
import type { Options } from "../home/.claude/skills/cleanup/contracts.ts";
import { drive, Rejected } from "../home/.claude/skills/cleanup/driver.ts";
import { fakeReview } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { fakeTicket } from "./fakes/ticket.ts";
import { assert, repo, run, sh, tmp } from "./harness.ts";

await run([
  ["a DIR inside the repo is rejected, or its state.json is never committed", async () => {
    repo();
    const sb = fakeSandbox();
    const deps = { git: (...a: string[]) => sb.git(".", ...a), sh: (c: string) => sb.sh(c, "."), review: fakeReview([{}]), runTicket: fakeTicket([]) };
    const opts: Options = { suite: "true", tier: "normal", passes: 3, base: sh("git rev-parse HEAD"), protected: [], log: resolve(tmp("log"), "log.jsonl") };
    const dir = "./.cleanup-run";
    try {
      await drive(dir, deps, { start: opts });
    } catch (e) {
      if (e instanceof Rejected) return;
      throw e;
    }
    await drive(dir, deps, { answer: {} }); // simplify, with no edits
    const committed = sh("git log --name-only --format=");
    assert(!committed.includes("state.json"), `cleanup committed its own state: ${committed}`);
  }],
]);
