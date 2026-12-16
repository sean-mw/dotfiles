// The rule texts agents get. Trial runs prove the rules. Tests check only
// their mechanical backstops: patches add only marked files, each finding lands
// in exactly one group, and the gate needs check and suite green on the commit alone.
import type { Known, Tier } from "./contracts.ts";

// Normal tier asks for real-use harm, since fabricated states produced fixes nobody needed.
export const BAR = {
  normal: "Prove only a finding that matters: a user-visible failure in ordinary use, such as wrong output, lost data, or a command that errors or hangs. Leave cosmetic issues, rare inputs, wording and hygiene unproven. Each test must drive the code the way it's really used: through its real entry points (a CLI, an API, an exported function), with input and dependency behavior that real use produces. A mock is fine if it behaves like the real dependency. Every state a test sets up, including what a mock or stand-in does, must be one real use produces. So no faked crash mid-run, planted lock file, impossible input, or dependency that fails once and then passes. When in doubt, write no test and leave the finding unproven.",
  high: "Prove only a finding that does real harm, though rarer inputs count. Each test should drive the code through its real entry points. It may fabricate states, such as a faked crash mid-run or a planted lock file.",
};
// The worth-fixing rule, given to the author at every judgment. It is what makes runs converge.
export const OWN = "You are the author and own fit and intent. A fix must cost less complexity than the harm it prevents, and fit the codebase cleanly, so never add tech debt or a special case to make a check pass. Fix the root of a problem: prefer one redesign that removes a class of issues to several point fixes. A change that alters behavior, an interface or a feature, or that has more than one reasonable answer, is an escalation.";
// known.md keeps a drop's reason, so it must not lean on ids that mean nothing next pass.
export const DROP = "A drop's reason stands alone: name what it duplicates by its summary, never by its id.";
export const REOPENED = "An item with reopens was dropped or escalated before, as reopens.known says, and a reviewer raised it again with new evidence. Judge it on that evidence.";

// ── Author ──
export const WRITING = "Edit the prose files listed below to follow the writing rules in CLAUDE.md and to name the actor: \"The config is loaded at startup\" becomes \"Claude Code loads the config at startup.\" Reword a sentence only to fix a rule it breaks. Keep every claim, condition and number. In instructions to a model, words like must, never, only, unless and when carry the meaning, so keep them and their order. Don't touch code blocks, frontmatter, commands, paths or quotes. Finish with a list of what you changed and which rule each change fixes.";
export const SIMPLIFY = `Run the simplify skill on the diff since base, which this need gives, not against the default branch. If the branch changed prose files, spawn a general-purpose agent with those files and these instructions: "${WRITING}" Read the resulting diff against the goal and intent, and undo any change that doesn't fit or loses meaning. Don't commit. The script checks the suite and commits. ${OWN}`;
export const SORT = `The review found these problems. An item with a test is proven: check runs the test in the patch at test. The rest are unproven, design notes included. Put each item, by its index, in exactly one group. ticket: proven items only. Findings that share a cause go in one ticket, which fixes the cause and gets all their tests. Prefer that wherever a cause covers several findings. Start a multi-item ticket's reason with a sentence naming the fix, since it becomes the commit subject. fix: unproven items only, when the fix is tiny and clearly removes real harm. Fix them in the working tree now, without committing. drop: the harm doesn't justify the complexity of a fix, such as a niche edge case or a note a ticket already covers. Unproven items default to drop. escalate: it could cause data loss, a security hole or wrong results and you can't judge it, or the fix needs the user. An item marked preexisting predates the branch: drop it unless the fix is small and in a file the branch already changes. A bigger one is an escalation that suggests a follow-up, never part of this branch. ${DROP} ${REOPENED} Put a reopened item in a ticket with new findings that share its cause. The script checks the suite and commits your fixes. ${OWN}`;
export const FIT = `An agent fixed a proven finding in its own worktree, or stopped and proposed something outside its ticket. Read the diff and its concerns, or the proposal. Reject a fix that adds a special case, patches a symptom, or adds more complexity than the harm it prevents, or whose test encodes current rather than intended behavior. accept: the fix fits. retry: a better fix exists, such as one a concern names, or the proposal holds with a new scope. The reason is added to the ticket and it runs once more. drop: no fix is worth its cost here, so it goes to known.md. escalate: it needs the user. A second retry drops a fix and escalates a stop. ${OWN}`;
export const FOLD = "These tests came with the tickets, each in its own file with cleanup-N in its name. Move each one into the test file where it belongs, in that file's style and up to the codebase's standards as if you wrote it (naming, shared setup, no overlap with existing tests), and delete the marked file. Don't commit. Answer {} and the script checks that no marked file remains and that the suite passes, then commits.";
export const REPORT = "Converged: yes, or no and why.\nFixed:\n  file:line  what changed\nNeeds you:\n1. file:line  the problem. (a) ..., recommended. (b) ...\nUnreviewed: each commit no later pass reviewed. Look at it yourself.\nDropped: N, in <known.md path>. Passes: N. Suite: <command>.";
// Every escalation is listed, since hiding one hides work the human must do.
export const DONE = `The run is over. Read the whole diff since base, which this need gives. If it mixes unrelated changes or is too big to review in one sitting, add an escalation for splitting it. Then write the report in this format, listing every escalation and naming every gap, including a hit pass cap:\n${REPORT}\nDon't push. End the run at the report without waiting for a reply.`;
export const COUNTEREXAMPLE = "Judge a contract test's strength only by counterexample, never by its prose. It is too weak if a fake passes it but makes the parent glue's tests fail. It is too strict if a fake fails it but passes every glue test. At the root, end-to-end tests play the glue's role. Add each counterexample fake as a new file with a cleanup-N marker, beside the fakes it challenges.";

// ── Review ──
// mergeBase is where the branch starts. Older defects aren't the branch's to fix, so they come back marked preexisting.
export const FINDER = (o: { tier: Tier; base: string; mergeBase: string; known: Known[] }) =>
  `Run the code-review skill with args ${o.tier === "high" ? "high" : "medium"} on the diff from ${o.base} to HEAD. Never pass --fix or --comment. Only report: don't modify, create or commit any file. Report bugs as findings, and design problems as design feedback with its evidence. You may report a defect that predates ${o.mergeBase}, where the branch starts, marked preexisting.${o.known.length ? ` These issues are already judged, so leave them out unless you have new evidence: it's more severe than judged, a simpler fix exists, or it shares a root cause with a new finding. Then report it with reopens.\n${o.known.map((k) => `${k.id} ${k.text}`).join("\n")}` : ""}`;
// list holds only provable findings: no design notes and nothing preexisting.
export const PROVER = (o: { tier: Tier; base: string; list: string }) =>
  `A review of the diff from ${o.base} to HEAD reported these findings:\n${o.list}\n\nFor each finding a test can prove, add a failing test in a new file beside the project's tests, in their style, named the way they are plus a cleanup-N marker (test_stats_cleanup_1.py, stats.cleanup-1.test.ts). Touch no other file, even if the project's suite won't find the new one: the check runs it, and it's folded into the right test file later. ${BAR[o.tier]} Write no test for a finding no such test can prove, or one you find is wrong. Run each test and confirm it fails because of the defect, not for another reason. Commit each test on its own, with only its test files, using git -c commit.gpgsign=false commit --no-verify, and its check as the commit subject. Never change non-test code. Report the check for each finding you proved, by its number, and why you left each other finding unproven.`;
// Descriptions for the finder's and prover's answer schemas.
export const FIELDS = {
  findings: "Bugs. Empty if you found none.",
  design: "Design feedback. Empty if you have none.",
  file: "Repo-relative path of the file with the defect.",
  line: "1-based, in the current file. Omit if no line fits.",
  summary: "In two or three sentences: the defect, its root cause, and a concrete input or state that shows it.",
  fix: "The change to the code that removes the root cause, in a sentence or two. Prose, not code. Name no test, since one is written for it separately.",
  preexisting: "True if the defect predates the branch.",
  designSummary: "The design problem and the change you'd make, in two or three sentences.",
  evidence: "file:line references, or a bug class's instances. Empty if it's only an opinion.",
  reopens: "Only to raise a known item again, with new evidence.",
  reopensId: "The known item's id, like K3.",
  reopensEvidence: "What's new: it's more severe than judged, a simpler fix exists, or it shares a root cause with a new finding.",
  proofs: "One per finding you proved. Empty if none.",
  proofId: "The finding's number.",
  check: "A command, run from the repo root, that runs only the new test. It fails because of the defect and passes once it's fixed.",
  unproven: "One per finding you didn't prove, with why.",
  unprovenReason: "A few words.",
};

// ── Ticket ──
// Given to a ticket's agent after the ticket itself.
export const TICKET = "Make the check pass without editing it, and keep the suite green. Fix causes, not symptoms: no special cases, hardcoded values or skipped checks. You can read any file, edit or create only the files in scope, and run only the check and the suite, one at a time. If the clean change needs something outside scope, or the check itself looks wrong, stop and say what should change instead of working around it. If earlier attempts' transcripts are linked, read them before repeating an approach.";
// Tickets run one after another, so a task written at review can quote code an earlier ticket changed.
export const STALE = "This was written at review, and earlier tickets may have changed the code since. Where a quote here differs from the code, trust the code and the test.";
export const DENIED = "Outside the ticket: edit only files in scope, and run only the check and the suite.";
// Descriptions for the ticket agent's reply schema.
export const REPLY = {
  status: "stop: the clean change needs something outside scope, or the check looks wrong.",
  summary: "What you changed, or if you stopped, what should change instead.",
  concerns: "A better approach than the one the ticket asks for, if you see one.",
};
