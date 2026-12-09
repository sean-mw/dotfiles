#!/usr/bin/env bun
// One review pass over the diff from --base to HEAD, in a disposable worktree,
// so the caller's checkout is never touched. Finders run in parallel and only
// report. Then a prover commits a failing test for each finding it can prove,
// saved as a patch in DIR/tests and named in the finding's test field. A
// finding whose check passes on the current code is disproved and dropped.
// Issues listed in DIR/known.md are reported again only with new evidence. Prints findings,
// unproven, design and stats as JSON, and appends the stats to DIR/log.jsonl.
// The prover has unrestricted Bash and the finders have Bash, which is fine
// since everything runs in a disposable local worktree.
import { query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod@4.6.7";
import { MARKED } from "./cleanup.ts";

const Reopens = z.object({ id: z.string().describe("The known item's id, like K3."), evidence: z.string().describe("What's new: it's more severe than judged, a simpler fix exists, or it shares a root cause with a new finding.") })
  .optional().describe("Only to raise a known item again, with new evidence.");
const Finding = z.object({
  file: z.string().describe("Repo-relative path of the file with the defect."),
  line: z.number().int().optional().describe("1-based, in the current file. Omit if no line fits."),
  summary: z.string().describe("In two or three sentences: the defect, its root cause, and a concrete input or state that shows it."),
  fix: z.string().describe("The change to the code that removes the root cause, in a sentence or two. Prose, not code. Name no test, since one is written for it separately."),
  preexisting: z.boolean().optional().describe("True if the defect predates the branch."),
  reopens: Reopens,
});
const Design = z.object({
  summary: z.string().describe("The design problem and the change you'd make, in two or three sentences."),
  evidence: z.array(z.string()).describe("file:line references, or a bug class's instances. Empty if it's only an opinion."),
  reopens: Reopens,
});
const Report = z.object({
  findings: z.array(Finding).describe("Bugs. Empty if you found none."),
  design: z.array(Design).describe("Design feedback. Empty if you have none."),
});
const Proofs = z.object({
  same: z.array(z.array(z.number().int()).min(2)).describe("Each group of items that make the same point about the same code, by number. Empty if none."),
  proofs: z
    .array(
      z.object({
        id: z.number().int().describe("The finding's number."),
        check: z.string().describe("A command, run from the repo root, that runs only the new test. It fails because of the defect and passes once it's fixed."),
      }),
    )
    .describe("One per finding you proved. Empty if none."),
  unproven: z.array(z.object({ id: z.number().int(), reason: z.string().describe("A few words.") })).describe("One per finding you didn't prove, with why."),
});
type Finding = z.infer<typeof Finding>;
type Item = Finding | z.infer<typeof Design>;

const FOCUS = {
  implementation: "Look for bugs in the code.",
  architecture: "Look at the design: glue, code in the wrong layer, duplication and missing abstractions. Report mostly design feedback.",
};
const BAR = {
  normal:
    "Prove only a finding that matters: a user-visible failure in ordinary use, such as wrong output, lost data, or a command that errors or hangs. Leave cosmetic issues, rare inputs, wording and hygiene unproven. Each test must drive the code the way it's really used: through its real entry points (a CLI, an API, an exported function), with input and dependency behavior that real use produces. A mock is fine if it behaves like the real dependency. Every state a test sets up, including what a mock or stand-in does, must be one real use produces. So no faked crash mid-run, planted lock file, impossible input, or dependency that fails once and then passes. When in doubt, write no test and leave the finding unproven.",
  high: "Prove only a finding that does real harm, though rarer inputs count. Each test should drive the code through its real entry points. It may fabricate states, such as a faked crash mid-run or a planted lock file.",
};
const USAGE = "usage: review.ts DIR [--base REF] [--focus implementation|architecture] [--tier normal|high] [--reviewers N] [--setup CMD]";

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}:\n${r.stderr.trim()}`);
  return r.stdout;
};
// The installed Claude Code, not the SDK's bundled copy.
const claude = Bun.which("claude") ?? undefined;

async function ask<T extends z.ZodType>(schema: T, prompt: string, cwd: string, options: object = {}): Promise<z.infer<T>> {
  for await (const m of query({
    prompt,
    options: {
      cwd,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      settingSources: ["project"],
      pathToClaudeCodeExecutable: claude,
      outputFormat: { type: "json_schema", schema: z.toJSONSchema(schema, { target: "draft-7" }) },
      ...options,
    },
  })) {
    if (m.type === "result") {
      if (m.subtype !== "success") throw new Error(`An agent failed: ${m.subtype}`);
      if (m.structured_output === undefined) throw new Error("An agent succeeded without structured output.");
      return schema.parse(m.structured_output);
    }
  }
  throw new Error("An agent ended without a result.");
}

export async function main(args: string[]): Promise<number> {
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        base: { type: "string" },
        focus: { type: "string", default: "implementation" },
        tier: { type: "string", default: "normal" },
        reviewers: { type: "string", default: "3" },
        setup: { type: "string" },
      },
    }));
  } catch {
    console.error(USAGE);
    return 2;
  }
  const focus = values.focus as keyof typeof FOCUS;
  const tier = values.tier as keyof typeof BAR;
  const reviewers = Number(values.reviewers);
  if (positionals.length !== 1 || !(focus in FOCUS) || !(tier in BAR) || !Number.isInteger(reviewers) || reviewers < 1) {
    console.error(USAGE);
    return 2;
  }
  const dir = resolve(positionals[0]);
  const known = existsSync(resolve(dir, "known.md")) ? readFileSync(resolve(dir, "known.md"), "utf8").trim() : "";
  const head = git(".", "rev-parse", "HEAD").trim();
  const branch = ["origin/HEAD", "main", "master"].find((r) => spawnSync("git", ["rev-parse", "-q", "--verify", `${r}^{commit}`]).status === 0);
  // Where the branch starts, so a bug from an earlier commit of it isn't pre-existing when --base reviews only part of it.
  const origin = branch && git(".", "merge-base", "HEAD", branch).trim();
  const ref = values.base ?? origin;
  if (!ref) throw new Error("No default branch found. Pass --base.");
  const base = git(".", "rev-parse", "--verify", `${ref}^{commit}`).trim();

  const wt = realpathSync(mkdtempSync(resolve(tmpdir(), "review-")));
  git(".", "worktree", "add", "-q", "--detach", wt, head);
  try {
    const finder = `Run the code-review skill with args ${tier === "high" ? "high" : "medium"} on the diff from ${base} to HEAD. Never pass --fix or --comment. ${FOCUS[focus]} Only report: don't modify, create or commit any file. Report bugs as findings, and design problems as design feedback with its evidence. You may report a defect that predates ${origin || base}, where the branch starts, marked preexisting.${known ? ` These issues are already judged, so leave them out unless you have new evidence: it's more severe than judged, a simpler fix exists, or it shares a root cause with a new finding. Then report it with reopens.\n${known}` : ""}`;
    const settled = await Promise.allSettled(
      Array.from({ length: reviewers }, () => ask(Report, finder, wt, { disallowedTools: ["Edit", "Write", "NotebookEdit"] })),
    );
    const reports = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
    const errors = settled.flatMap((s) => (s.status === "rejected" ? [s.reason] : []));
    if (!reports.length) throw errors[0];
    for (const e of errors) console.error(`A finder failed, so the review continues without it: ${e instanceof Error ? e.message : e}`);
    // Findings first, so a group that holds one is kept as a finding.
    const all: Item[] = [...reports.flatMap((r) => r.findings), ...reports.flatMap((r) => r.design)];
    // Pre-existing defects aren't the branch's to fix, so they skip proof and go to triage.
    const proves = (x: Item) => "file" in x && !x.preexisting;
    const list = all.map((x, i) => `${i + 1}. ${"file" in x ? `${x.file}${x.line ? `:${x.line}` : ""}${x.preexisting ? " (predates the branch)" : ""}` : "Design"}: ${x.summary}`).join("\n");
    const prover = `A review of the diff from ${base} to HEAD reported these items:\n${list}\n\nReviewers often make one point in different words. Report under same each group of items that make the same point about the same code, even in other words. Prove only the first item of a group, and no design item or one that predates the branch. For each finding a test can prove, add a failing test in a new file beside the project's tests, in their style, named the way they are plus a cleanup-N marker (test_stats_cleanup_1.py, stats.cleanup-1.test.ts). Touch no other file, even if the project's suite won't find the new one: the check runs it, and it's folded into the right test file later. ${BAR[tier]} Write no test for a finding no such test can prove, or one you find is wrong. Run each test and confirm it fails because of the defect, not for another reason. Commit each test on its own, with only its test files, using git -c commit.gpgsign=false commit --no-verify, and its check as the commit subject. Never change non-test code. Report the check for each finding you proved, by its number, and why you left each other finding unproven.`;
    if (all.some(proves) && values.setup) {
      const r = spawnSync("sh", ["-c", values.setup], { cwd: wt, encoding: "utf8", maxBuffer: 1 << 30, timeout: 10 * 60 * 1000 });
      if (r.status !== 0) throw new Error(`setup failed:\n${r.stdout}${r.stderr}`);
    }
    const { proofs, unproven: skipped, same } = all.length > 1 || all.some(proves) ? await ask(Proofs, prover, wt) : { proofs: [], unproven: [], same: [] };
    // A patch may only add marked test files, so no source edit rides along into a ticket.
    const patches = new Map<string, string>();
    for (const c of git(wt, "rev-list", "--reverse", `${head}..HEAD`).split("\n").filter(Boolean)) {
      // Alternating status and name, so each status must be A and each name marked.
      const parts = git(wt, "diff", "--name-status", "-z", "--no-renames", `${c}^`, c).split("\0").filter(Boolean);
      if (!parts.length || !parts.every((p, i) => (i % 2 ? MARKED.test(p) : p === "A"))) continue;
      patches.set(git(wt, "log", "-1", "--format=%s", c).trim(), git(wt, "diff", "--binary", `${c}^`, c));
    }
    // Each check runs on HEAD plus the accepted tests only. No -x, so ignored dependencies stay.
    git(wt, "checkout", "-qf", "--detach", head);
    git(wt, "clean", "-fdq");
    for (const patch of patches.values()) {
      const r = spawnSync("git", ["apply", "-"], { cwd: wt, input: patch, encoding: "utf8" });
      if (r.status !== 0) throw new Error(`git apply failed in ${wt}:\n${r.stderr.trim()}`);
    }

    mkdirSync(resolve(dir, "tests"), { recursive: true });
    // Earlier passes into DIR left patches that their findings still name.
    let n = Math.max(0, ...readdirSync(resolve(dir, "tests")).map((p) => Number(/^(\d+)\.patch$/.exec(p)?.[1] ?? 0)));
    // Each item points to the first of its group, which carries how many reviewers raised it.
    const first = all.map((_, i) => i);
    for (const g of same) {
      const ids = g.map((id) => id - 1).filter((i) => all[i]);
      for (const i of ids) first[i] = Math.min(...ids);
    }
    type Out = Item & { raised: number };
    const findings: (Out & { check: string; test: string })[] = [];
    const unproven: (Out & { reason?: string })[] = [];
    const design: Out[] = [];
    all.forEach((x, i) => {
      if (first[i] !== i) return;
      const f = { ...x, raised: first.filter((j) => j === i).length };
      if (!("file" in x)) return (x.evidence.length ? design : unproven).push(f);
      if (!proves(x)) return unproven.push(f);
      const check = proofs.find((p) => first[p.id - 1] === i)?.check;
      const patch = check && patches.get(check);
      if (!check || !patch) return unproven.push({ ...f, reason: skipped.find((u) => first[u.id - 1] === i)?.reason });
      // A timeout counts as not disproved.
      if (spawnSync("sh", ["-c", check], { cwd: wt, stdio: "ignore", timeout: 10 * 60 * 1000 }).status === 0)
        return console.error(`Disproved, its check passes: ${f.summary}`);
      const test = resolve(dir, "tests", `${++n}.patch`);
      writeFileSync(test, patch);
      findings.push({ ...f, check, test });
    });

    const stats = {
      reviewers: reports.map((r) => r.findings.length + r.design.length),
      failed: errors.length,
      merged: first.filter((f, i) => f === i).length,
      proven: findings.length,
      unproven: unproven.length,
      design: design.length,
    };
    appendFileSync(resolve(dir, "log.jsonl"), `${JSON.stringify({ time: new Date().toISOString(), base, head, focus, tier, ...stats })}\n`);
    console.log(JSON.stringify({ findings, unproven, design, stats }, null, 2));
    return 0;
  } finally {
    git(".", "worktree", "remove", "--force", wt);
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
