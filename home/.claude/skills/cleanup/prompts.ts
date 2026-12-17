import type { Tier } from "../../lib/ticket/ticket.ts";
import type { Known } from "./review.ts";
export const BAR: Record<Tier, string> = {
  normal: "Prove only a finding that matters: a user-visible failure in ordinary use, such as wrong output, lost data, or a command that errors or hangs. Leave cosmetic issues, rare inputs, wording and hygiene unproven. Each test must drive the code the way it's really used: through its real entry points (a CLI, an API, an exported function), with input and dependency behavior that real use produces. A mock is fine if it behaves like the real dependency. Every state a test sets up, including what a mock or stand-in does, must be one real use produces. So no faked crash mid-run, planted lock file, impossible input, or dependency that fails once and then passes. When in doubt, write no test and leave the finding unproven.",
  high: "Prove only a finding that does real harm, though rarer inputs count. Each test should drive the code through its real entry points. It may fabricate states, such as a faked crash mid-run or a planted lock file.",
};
export const FINDER = (o: { tier: Tier; base: string; mergeBase: string; known: Known[] }) =>
  `Run the code-review skill with args ${o.tier === "high" ? "high" : "medium"} on the diff from ${o.base} to HEAD. Never pass --fix or --comment. Only report: don't modify, create or commit any file. Report bugs as findings, and design problems as design feedback with its evidence. You may report a defect that predates ${o.mergeBase}, where the branch starts, marked preexisting.${o.known.length ? ` These issues are already judged, so leave them out:\n${o.known.map((k) => `${k.id} ${k.text}`).join("\n")}` : ""}`;
export const PROVER = (o: { tier: Tier; base: string; provable: string }) =>
  `A review of the diff from ${o.base} to HEAD reported these findings:\n${o.provable}\n\nFor each finding a test can prove, add a failing test in a new file beside the project's tests, in their style, named the way they are plus a cleanup-N marker (test_stats_cleanup_1.py, stats.cleanup-1.test.ts). Touch no other file, even if the project's suite won't find the new one: the check runs it, and it's folded into the right test file later. ${BAR[o.tier]} Write no test for a finding no such test can prove, or one you find is wrong. Run each test and confirm it fails because of the defect, not for another reason. Commit each test on its own, with only its test files, using git -c commit.gpgsign=false commit --no-verify, and its check as the commit subject. Never change non-test code. Report the check for each finding you proved, by its number, and why you left each other finding unproven.`;
export const REVIEW_FIELDS = {
  findings: "Bugs. Empty if you found none.",
  design: "Design feedback. Empty if you have none.",
  file: "Repo-relative path of the file with the defect.",
  line: "1-based, in the current file. Omit if no line fits.",
  summary: "In two or three sentences: the defect, its root cause, and a concrete input or state that shows it.",
  fix: "The change to the code that removes the root cause, in a sentence or two. Prose, not code. Name no test, since one is written for it separately.",
  preexisting: "True if the defect predates the branch.",
  designSummary: "The design problem and the change you'd make, in two or three sentences.",
  evidence: "file:line references, or a bug class's instances. Empty if it's only an opinion.",
  proofs: "One per finding you proved. Empty if none.",
  proofId: "The finding's number.",
  check: "A command, run from the repo root, that runs only the new test. It fails because of the defect and passes once it's fixed.",
  unproven: "One per finding you didn't prove, with why.",
  unprovenReason: "A few words.",
};
