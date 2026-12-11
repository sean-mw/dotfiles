// Contract tests, one per promise clause. Each suite takes a factory, so the
// same tests run against the fakes now and the real modules later. Run with
// `bun test/contracts.ts`.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GitError, type Review, type RunTicket, type Sandbox, type Ticket } from "../home/.claude/skills/cleanup/contracts.ts";
import { fakeReview, type Said } from "./fakes/review.ts";
import { fakeSandbox } from "./fakes/sandbox.ts";
import { type AgentDoes, fakeTicket } from "./fakes/ticket.ts";
import { assert, checkout, repo, run, sh, throws, tmp } from "./harness.ts";

type Case = [string, () => Promise<void>];

export const sandboxContract = (make: () => Sandbox): Case[] => [
  ["withWorktree leaves the caller's checkout unchanged, even if fn throws", async () => {
    repo();
    sh("echo dirty >> a.txt && echo new > c.txt");
    const before = checkout();
    await throws(() => make().withWorktree("HEAD", async (dir) => {
      sh("echo x > a.txt && git commit -qam x", dir);
      throw new Error("boom");
    }));
    assert(checkout() === before, checkout());
  }],
  ["commits made inside the worktree outlive it", async () => {
    repo();
    const sha = await make().withWorktree("HEAD", async (dir) => sh("echo x > a.txt && git commit -qam x && git rev-parse HEAD", dir));
    assert(sh(`git show ${sha}:a.txt`) === "x");
  }],
  ["sh gives ok and the last 20 lines of output", async () => {
    const sb = make();
    const r = sb.sh("seq 30; exit 1", ".");
    assert(!r.ok && r.out === Array.from({ length: 20 }, (_, i) => i + 11).join("\n"), r.out);
  }],
  ["git throws GitError on a non-zero exit", async () => {
    repo();
    await throws(async () => make().git(".", "rev-parse", "nope"), GitError);
  }],
];

// The repo has a.txt "bug". The test file checks a.txt says "fixed".
const ticket = (t: Partial<Ticket> = {}): Ticket => ({
  title: "Fix a", task: "Make a.txt say fixed.", scope: ["a.txt"], check: "sh t.cleanup-1.sh", suite: "test ! -e broken",
  test: "diff --git a/t.cleanup-1.sh b/t.cleanup-1.sh\nnew file mode 100644\n--- /dev/null\n+++ b/t.cleanup-1.sh\n@@ -0,0 +1 @@\n+grep -q fixed a.txt\n",
  tier: "normal", base: sh("git rev-parse HEAD"), ...t,
});
const changed = (sha: string) => sh(`git diff --name-only ${sha}^ ${sha}`).split("\n").sort().join();
export const ticketContract = (make: (agent: AgentDoes[]) => RunTicket): Case[] => [
  ["a pass commit's parent is base, and check and suite pass on it alone", async () => {
    repo();
    const t = ticket();
    sh("git commit -q --allow-empty -m later");
    const r = await make([{ files: { "a.txt": "fixed\n" } }])(t);
    assert(r.status === "pass" && sh(`git rev-parse ${r.sha}^`) === t.base, JSON.stringify(r));
    const wt = tmp("check");
    sh(`git worktree add -q --detach ${wt} ${r.sha} && cd ${wt} && ${t.check} && ${t.suite}`);
  }],
  ["a fix the check doesn't accept, or that breaks the suite, fails", async () => {
    repo();
    const r = await make([{ files: { "a.txt": "nope\n" } }, { files: { "a.txt": "fixed\n", broken: "" } }]);
    assert((await r(ticket())).status === "fail");
    assert((await r(ticket({ scope: ["a.txt", "broken"] }))).status === "fail");
  }],
  ["a pass changes only scope files and the test's files, and keeps the test as given", async () => {
    repo();
    const r = make([{ files: { "a.txt": "fixed\n", "b.txt": "x" } }, { files: { "a.txt": "fixed\n", "t.cleanup-1.sh": "true\n" } }]);
    for (const scope of [["a.txt"], ["a.txt", "t.cleanup-1.sh"]]) {
      const res = await r(ticket({ scope }));
      assert(res.status !== "pass" || (changed(res.sha) === "a.txt,t.cleanup-1.sh" && sh(`git show ${res.sha}:t.cleanup-1.sh`) === "grep -q fixed a.txt"), JSON.stringify(res));
    }
  }],
  ["a deny path is never edited, even when scope covers it", async () => {
    repo();
    const res = await make([{ files: { "a.txt": "fixed\n" } }])(ticket({ deny: ["a.txt"] }));
    assert(res.status !== "pass" || !changed(res.sha).includes("a.txt"), JSON.stringify(res));
  }],
  ["an agent that stops returns its proposal", async () => {
    repo();
    const res = await make([{ stop: "widen the scope to b.txt" }])(ticket());
    assert(res.status === "stop" && res.proposal.includes("b.txt"), JSON.stringify(res));
  }],
];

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
    ["a reviewer failure throws", async () => {
      repo();
      await throws(() => make([new Error("reviewer died")])({ tier: "normal", known: [], base: "HEAD", log: resolve(tmp("log"), "l") }));
    }],
  ];
};

if (import.meta.main)
  await run([
    ...sandboxContract(() => fakeSandbox()),
    ...ticketContract((agent) => fakeTicket(agent)),
    ...reviewContract((said) => fakeReview(said)),
  ]);
