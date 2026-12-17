import { resolve } from "node:path";
import type { Options } from "../../home/.claude/skills/cleanup/driver.ts";
import type { Unproven } from "../../home/.claude/skills/cleanup/review.ts";
import { sh, tmp } from "../harness.ts";
import { type Claim, fakeReview, type Said } from "./review.ts";
import { fakeSandbox } from "./sandbox.ts";
import { type AgentDoes, fakeTicket } from "./ticket.ts";

export const claim = (n: number, file = "a.txt", line = 1): Claim => ({
  file, line, summary: `bug ${n} in ${file}`, fix: `fix ${file}`,
  check: `sh t${n}.cleanup-${n}.sh`, test: { path: `t${n}.cleanup-${n}.sh`, body: `grep -q fixed ${file}\n` },
});
export const unproven = (n: number, file = "b.txt"): Unproven => ({ file, line: 1, summary: `note ${n}`, reason: "no test" });
export const fix = (...files: string[]): AgentDoes => ({ files: Object.fromEntries(files.map((f) => [f, "fixed\n"])) });
export function live(s: { said: Said[]; agent?: AgentDoes[] }) {
  const sb = fakeSandbox();
  return { git: sb.git, sh: sb.sh, review: fakeReview(s.said), runTicket: fakeTicket(s.agent ?? []) };
}
export const options = (o: Partial<Options> = {}): Options =>
  ({ suite: "true", tier: "normal", passes: 3, base: sh("git rev-parse HEAD"), protected: [], known: [], log: resolve(tmp("log"), "log.jsonl"), ...o });
