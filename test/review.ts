import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Review } from "../home/.claude/skills/cleanup/review.ts";
import { fakeReview, type Said } from "./fakes/review.ts";
import { assert, checkout, type Case, repo, run, sh, throws, tmp } from "./harness.ts";

const claim = (path: string, check = `sh ${path}`) => ({ file: "a.txt", line: 1, summary: `bug via ${path}`, fix: "fix it", check, test: { path, body: "grep -q fixed a.txt\n" } });
export const reviewContract = (make: (said: Said[]) => Review): Case[] => {
  const proven = async (said: Said) => {
    repo({ "a.txt": "bug\n", "old.cleanup-1.sh": "true\n" });
    const out = await make([said])({ tier: "normal", known: [], base: sh("git rev-parse HEAD"), log: resolve(tmp("log"), "log.jsonl") });
    return out.proven.map((p) => p.summary).join();
  };
  return [
    ["each test patch only adds new marked files", async () => {
      const got = await proven({ proven: [claim("t.cleanup-1.sh"), claim("t.sh"), claim("old.cleanup-1.sh")] });
      assert(got === "bug via t.cleanup-1.sh", got);
    }],
    ["each check fails on today's HEAD", async () => {
      const got = await proven({ proven: [claim("t.cleanup-1.sh"), claim("u.cleanup-2.sh", "true")] });
      assert(got === "bug via t.cleanup-1.sh", got);
    }],
    ["a test patch applies to HEAD and adds the test as written", async () => {
      repo();
      const [p] = (await make([{ proven: [claim("t.cleanup-1.sh")] }])({ tier: "normal", known: [], base: "HEAD", log: resolve(tmp("log"), "l") })).proven;
      sh(`git apply - <<'EOF'\n${p.test}EOF`);
      assert(readFileSync("t.cleanup-1.sh", "utf8") === "grep -q fixed a.txt\n" && sh(`${p.check} || echo fails`) === "fails");
    }],
    ["a problem older than the merge-base is never proven", async () => {
      const got = await proven({ proven: [{ ...claim("t.cleanup-1.sh"), preexisting: true }] });
      assert(got === "", got);
    }],
    ["the caller's checkout is untouched, and run stats go to log", async () => {
      repo();
      sh("echo dirty >> a.txt");
      const before = checkout();
      const log = resolve(tmp("log"), "log.jsonl");
      await make([{ proven: [claim("t.cleanup-1.sh")] }])({ tier: "normal", known: [], base: "HEAD", log });
      assert(checkout() === before && existsSync(log) && readFileSync(log, "utf8").trim().split("\n").length === 1, checkout());
    }],
    ["what review can't prove comes back unproven, and a problem older than the merge-base is marked preexisting", async () => {
      repo();
      const note = { file: "b.txt", line: 1, summary: "a design note", reason: "no test" };
      const out = await make([{ proven: [claim("t.sh"), { ...claim("u.cleanup-2.sh"), preexisting: true }], unproven: [note] }])({ tier: "normal", known: [], base: "HEAD", log: resolve(tmp("log"), "l") });
      const got = out.unproven.map((u) => `${u.summary}${u.preexisting ? " (preexisting)" : ""}`).sort().join();
      assert(got === "a design note,bug via t.sh,bug via u.cleanup-2.sh (preexisting)", got);
    }],
    ["a reviewer failure throws", async () => {
      repo();
      await throws(() => make([new Error("reviewer died")])({ tier: "normal", known: [], base: "HEAD", log: resolve(tmp("log"), "l") }));
    }],
  ];
};

if (import.meta.main) await run(reviewContract((said) => fakeReview(said)));
