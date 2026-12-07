#!/usr/bin/env bun
// Runs a reviewer that may write and run tests, and prints its findings as
// JSON. Each finding's failing test is saved as a patch in DIR/tests and named
// in its test field, and the tree is put back as it was. A finding whose check
// passes on the current code is disproved and dropped. Issues listed in
// DIR/known.md are not reported again.
import { query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod@4.6.7";

const Finding = z.object({
  file: z.string().describe("Repo-relative path of the file with the defect."),
  line: z.number().int().optional().describe("1-based, in the current file. Omit if no line fits."),
  summary: z.string().describe("In two or three sentences: the defect, its root cause, and a concrete input or state that shows it."),
  fix: z.string().describe("The change that removes the root cause, in a sentence or two. Prose, not code."),
  check: z
    .string()
    .optional()
    .describe("A command, run from the repo root, that runs only your new test. It fails because of the defect and passes once it's fixed. Omit if no test can show it."),
});
const Review = z.object({ findings: z.array(Finding).describe("Empty if you found none.") });

const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8" });

export async function main(args: string[]): Promise<number> {
  if (args.length < 1 || args.length > 2) {
    console.error("usage: review.ts DIR [SUITE]");
    return 2;
  }
  const dir = resolve(args[0]);
  const suite = args[1];
  const known = existsSync(resolve(dir, "known.md")) ? readFileSync(resolve(dir, "known.md"), "utf8").trim() : "";
  const root = git("rev-parse", "--show-toplevel").stdout.trim();
  process.chdir(root);
  // A checkpoint commit of everything so far. The reviewer commits each test
  // on top of it, which splits the tests by finding.
  // A bad checkpoint would let restore() wipe whatever it missed.
  const must = (...args: string[]) => {
    const r = git(...args);
    if (r.status !== 0) throw new Error(`git ${args[0]} failed, so no review: ${r.stderr.trim()}`);
    return r.stdout.trim();
  };
  const index = must("write-tree");
  let head: string, base: string;
  try {
    must("add", "-A");
    const tree = must("write-tree");
    head = must("rev-parse", "HEAD");
    base = must("commit-tree", "--no-gpg-sign", tree, "-p", head, "-m", "review checkpoint");
    must("reset", "-q", "--soft", base);
  } catch (e) {
    git("read-tree", index);
    throw e;
  }
  // Back to exactly where it started: HEAD, index and worktree.
  const steps = [
    ["reset", "-q", "--hard", base],
    ["clean", "-fdq"],
    ["reset", "-q", "--soft", head],
    ["read-tree", index],
  ];
  // Stops at the first failure, since later steps assume the earlier ones worked.
  const restore = () => {
    for (const step of steps) {
      const r = git(...step);
      if (r.status !== 0)
        throw new Error(
          `git ${step.join(" ")} failed, so the tree may still hold the reviewer's changes: ${r.stderr.trim()}\n` +
            `base ${base}, head ${head}, index ${index}. To restore by hand:\n` +
            steps.map((s) => `git ${s.join(" ")}`).join(" && "),
        );
    }
  };
  // finally doesn't run when a signal kills the process. While the reviewer
  // runs, the first signal stops it instead, so it can't commit after the
  // restore, and finally restores. A second signal restores right away.
  const abort = new AbortController();
  let reviewing = false;
  const onSignal = (signal: NodeJS.Signals) => {
    if (reviewing && !abort.signal.aborted) return abort.abort();
    try {
      restore();
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
    }
    process.exit(128 + (signal === "SIGINT" ? 2 : 15));
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  const patches = new Map<string, string>();
  let findings: (z.infer<typeof Finding> & { test?: string })[] = [];
  try {
    let review: z.infer<typeof Review> | undefined;
    reviewing = true;
    for await (const m of query({
      prompt: `Run the code-review skill with args medium on this branch's changes against the default branch. Never pass --fix or --comment. For each finding a test can show, ${suite ? `add a failing test in a new file beside the project's tests, in their style, named the way they are plus a cleanup-N marker (test_stats_cleanup_1.py, stats.cleanup-1.test.ts). Touch no other file, even if the suite (${suite}) won't find the new one: the check runs it, and it's folded into the right test file later` : "prove the defect with a one-off command and add no file"}. Run each test and confirm it fails because of the defect, not for another reason. Commit each finding's test on its own, with only its test files, using git -c commit.gpgsign=false commit --no-verify, and the finding's check as the commit subject. Never change non-test code. Report the findings, plus any bug it missed that you can show the same way, in the required format.${known ? ` These issues are already known, so leave them out:\n${known}` : ""}`,
      options: {
        // Free rein: the prompt steers it, and everything it does is undone below.
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        settingSources: ["project"],
        // The installed Claude Code, not the SDK's bundled copy.
        pathToClaudeCodeExecutable: Bun.which("claude") ?? undefined,
        outputFormat: { type: "json_schema", schema: z.toJSONSchema(Review, { target: "draft-7" }) },
        abortController: abort,
      },
    })) {
      if (m.type === "result") {
        if (m.subtype !== "success") throw new Error(`The reviewer failed: ${m.subtype}`);
        review = Review.parse(m.structured_output);
      }
    }
    reviewing = false;
    if (!review) throw new Error("The reviewer ended without a result.");
    for (const c of git("rev-list", "--reverse", `${base}..HEAD`).stdout.split("\n").filter(Boolean))
      patches.set(git("log", "-1", "--format=%s", c).stdout.trim(), git("diff", "--binary", `${c}^`, c).stdout);
    findings = review.findings.filter((f) => {
      // A timeout counts as not disproved.
      if (!f.check || spawnSync("sh", ["-c", f.check], { stdio: "ignore", timeout: 10 * 60 * 1000 }).status !== 0) return true;
      console.error(`Disproved, its check passes: ${f.summary}`);
      return false;
    });
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    restore();
  }
  // Written after the clean, which would delete DIR if it were inside the repo.
  mkdirSync(resolve(dir, "tests"), { recursive: true });
  // Earlier passes into DIR left patches that their findings still name.
  let n = Math.max(0, ...readdirSync(resolve(dir, "tests")).map((p) => Number(/^(\d+)\.patch$/.exec(p)?.[1] ?? 0)));
  findings.forEach((f) => {
    const patch = f.check && patches.get(f.check);
    if (!patch) return;
    f.test = resolve(dir, "tests", `${++n}.patch`);
    writeFileSync(f.test, patch);
  });
  console.log(JSON.stringify({ findings }, null, 2));
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
