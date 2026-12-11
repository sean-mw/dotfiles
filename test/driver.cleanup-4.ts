// Glue test for driver.ts: a run started in a subdirectory still folds tests added at the root.
// Run with `bun test/driver.cleanup-4.ts`.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Need } from "../home/.claude/skills/cleanup/contracts.ts";
import { cleanup } from "../home/.claude/skills/cleanup/driver.ts";
import { fakeReview } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { fakeTicket } from "./fakes/ticket.ts";
import { assert, repo, run, sh, tmp } from "./harness.ts";

await run([
  ["started in a subdirectory, fold still asks for the marked test the fix added at the root", async () => {
    const root = repo();
    mkdirSync("sub");
    writeFileSync("sub/x.txt", "x\n");
    sh("git add -A && git commit -qm sub");
    process.chdir(resolve(root, "sub"));
    const sb = fakeSandbox();
    const needs: string[] = [];
    const author = async (need: Need): Promise<any> => {
      needs.push(need.kind === "step" ? need.step.when : need.kind);
      if (need.kind === "plan") return { groups: [{ action: "ticket", ids: [0], reason: "worth it" }] };
      if (need.kind === "fit") return { action: "accept", reason: "fits" };
      if (need.kind === "step" && need.step.when === "each pass") sh("git mv t1.cleanup-1.sh t1.sh", root);
      return {};
    };
    const claim = { file: "a.txt", line: 1, summary: "bug 1 in a.txt", fix: "fix a.txt", check: "sh t1.cleanup-1.sh", test: { path: "t1.cleanup-1.sh", body: "grep -q fixed a.txt\n" } };
    const opts = { suite: "true", tier: "normal" as const, passes: 2, base: sh("git rev-parse HEAD"), protected: [], log: resolve(tmp("log"), "log.jsonl") };
    const deps = { git: (...a: string[]) => sb.git(".", ...a), sh: (c: string) => sb.sh(c, "."), review: fakeReview([{ proven: [claim] }, {}]), runTicket: fakeTicket([{ files: { "a.txt": "fixed\n" } }]) };
    await cleanup(opts, { ...deps, author });
    assert(needs.join() === "start,plan,fit,each pass", needs.join());
  }],
]);
