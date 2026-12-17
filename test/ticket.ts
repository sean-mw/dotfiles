import type { RunTicket, Ticket } from "../home/.claude/skills/cleanup/ticket.ts";
import { type AgentDoes, fakeTicket } from "./fakes/ticket.ts";
import { assert, type Case, repo, run, sh, throws, tmp } from "./harness.ts";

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
    for (const res of [await r(ticket()), await r(ticket({ scope: ["a.txt", "broken"] }))])
      assert(res.status === "fail" && res.reasons.join("").trim(), JSON.stringify(res));
  }],
  ["a pass changes only scope files and the test's files, and keeps the test as given", async () => {
    repo();
    const r = make([{ files: { "a.txt": "fixed\n", "b.txt": "x" } }, { files: { "a.txt": "fixed\n", "t.cleanup-1.sh": "true\n" } }]);
    for (const scope of [["a.txt"], ["a.txt", "t.cleanup-1.sh"]]) {
      const res = await r(ticket({ scope }));
      assert(res.status !== "fail" || res.reasons.join("").trim(), JSON.stringify(res));
      assert(res.status !== "pass" || (changed(res.sha) === "a.txt,t.cleanup-1.sh" && sh(`git show ${res.sha}:t.cleanup-1.sh`) === "grep -q fixed a.txt"), JSON.stringify(res));
    }
  }],
  ["a deny path is never edited, even when scope covers it", async () => {
    repo();
    const res = await make([{ files: { "a.txt": "fixed\n" } }])(ticket({ deny: ["a.txt"] }));
    assert(res.status !== "pass" || !changed(res.sha).includes("a.txt"), JSON.stringify(res));
  }],
  ["an agent gets 3 tries to pass the gate", async () => {
    repo();
    const nope = { files: { "a.txt": "nope\n" } }, fixed = { files: { "a.txt": "fixed\n" } };
    const r = make([[nope, nope, fixed], [nope, nope, nope, fixed]]);
    assert((await r(ticket())).status === "pass" && (await r(ticket())).status === "fail");
  }],
  ["setup runs in the ticket's worktree first, and a failing setup throws", async () => {
    repo();
    const setup = "touch .ready && echo .ready >> $(git rev-parse --git-path info/exclude)";
    const res = await make([{ files: { "a.txt": "fixed\n" } }])(ticket({ setup, check: "test -e .ready && sh t.cleanup-1.sh" }));
    assert(res.status === "pass", JSON.stringify(res));
    await throws(() => make([{ files: { "a.txt": "fixed\n" } }])(ticket({ setup: "false" })));
  }],
  ["a pass carries the agent's concerns", async () => {
    repo();
    const res = await make([{ files: { "a.txt": "fixed\n" }, concerns: ["a regex would be simpler"] }])(ticket());
    assert(res.status === "pass" && res.concerns.join() === "a regex would be simpler", JSON.stringify(res));
  }],
  ["an agent crash throws", async () => {
    repo();
    await throws(() => make([new Error("agent died")])(ticket()));
  }],
  ["an agent that stops returns its proposal", async () => {
    repo();
    const res = await make([{ stop: "widen the scope to b.txt" }])(ticket());
    assert(res.status === "stop" && res.proposal.includes("b.txt"), JSON.stringify(res));
  }],
];

if (import.meta.main) await run(ticketContract((agent) => fakeTicket(agent)));
