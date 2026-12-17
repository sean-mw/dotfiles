import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Rejected } from "../home/.claude/skills/cleanup/driver.ts";
import { drive } from "../home/.claude/skills/cleanup/replay.ts";
import { claim, fix, live, options } from "./fakes/live.ts";
import { assert, repo, run, sh, throws, tmp } from "./harness.ts";

await run([
  ["a run pauses at each need and resumes from state.json without redoing a call, outside the repo", async () => {
    repo();
    const deps = live({ said: [{ proven: [claim(1)] }, {}], agent: [fix("a.txt")] });
    await throws(() => drive(".cleanup-run", deps, { start: options() }), Rejected);
    const dir = resolve(tmp("run"), "new");
    const kinds: string[] = [];
    const step = async (input: object) => kinds.push((await drive(dir, deps, input)).kind);
    await step({ start: options() });
    await step({ answer: {} });
    await step({});
    await step({ answer: { groups: [{ action: "ticket", ids: [0], reason: "worth it" }] } });
    await step({ answer: { action: "accept", reason: "fits" } });
    const state = readFileSync(resolve(dir, "state.json"), "utf8");
    await throws(() => drive(dir, deps, { answer: {} }), Rejected);
    assert(readFileSync(resolve(dir, "state.json"), "utf8") === state, "a rejected answer changed state.json");
    sh("git mv t1.cleanup-1.sh t1.sh");
    await step({ answer: {} });
    assert(kinds.join() === "step,sort,sort,fit,step,done", kinds.join());
    assert(deps.review.calls.length === 2 && deps.runTicket.calls.length === 1 && sh("git log --format=%s").split("\n").length === 3);
  }],
  ["a malformed answer is rejected and saves nothing", async () => {
    repo();
    const deps = live({ said: [{ proven: [claim(1)] }] });
    const dir = resolve(tmp("run"), "new");
    await drive(dir, deps, { start: options() });
    await drive(dir, deps, { answer: {} });
    const state = readFileSync(resolve(dir, "state.json"), "utf8");
    await throws(() => drive(dir, deps, { answer: { groups: [{ action: "ticket", ids: ["0"], reason: "r" }] } }), Rejected);
    assert(readFileSync(resolve(dir, "state.json"), "utf8") === state, "a rejected answer changed state.json");
  }],
]);
