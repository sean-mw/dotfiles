#!/usr/bin/env bun
// Runs a sandboxed reviewer that may write and run tests, and prints its
// findings as JSON. The files it edits are saved to DIR/tests.patch and taken
// back out of the tree. A finding whose check passes on the current code is
// disproved and dropped.
import { query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { relative, resolve } from "node:path";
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
  const root = git("rev-parse", "--show-toplevel").stdout.trim();
  process.chdir(root);
  // Staging separates the reviewer's edits from everything before it.
  git("add", "-A");
  let patch = "";
  let findings: z.infer<typeof Finding>[] = [];
  const edited = new Set<string>();
  try {
    let review: z.infer<typeof Review> | undefined;
    for await (const m of query({
      prompt: `Run the code-review skill with args medium on this branch's changes against the default branch. Never pass --fix or --comment. For each finding a test can show, add a failing test to the project's existing tests, in their file and style, ${suite ? `so the suite (${suite}) runs it` : "or, if it has none, prove the defect with a one-off command and add no file"}. Write files only with Edit or Write. Run each test and confirm it fails because of the defect, not for another reason. Never change non-test code. Report the findings, plus any bug it missed that you can show the same way, in the required format.`,
      options: {
        permissionMode: "default",
        settingSources: ["project"],
        // The installed Claude Code, not the SDK's bundled copy.
        pathToClaudeCodeExecutable: Bun.which("claude") ?? undefined,
        // Bash runs only inside the sandbox, which keeps writes in the repo.
        sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false },
        outputFormat: { type: "json_schema", schema: z.toJSONSchema(Review, { target: "draft-7" }) },
        canUseTool: async (tool, input) => {
          const p = resolve(String(input.file_path));
          const ok =
            ["Read", "Grep", "Glob", "Skill", "Agent"].includes(tool) ||
            (["Edit", "Write"].includes(tool) && p.startsWith(`${root}/`) && !p.startsWith(`${root}/.git/`));
          return ok ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "Not allowed for the reviewer." };
        },
      },
    })) {
      // Only files the reviewer edited go in the patch, not caches or test output.
      if (m.type === "assistant")
        for (const b of m.message.content)
          if (b.type === "tool_use" && ["Edit", "Write"].includes(b.name)) edited.add(relative(root, resolve(String(b.input.file_path))));
      if (m.type === "result") {
        if (m.subtype !== "success") throw new Error(`The reviewer failed: ${m.subtype}`);
        review = Review.parse(m.structured_output);
      }
    }
    if (!review) throw new Error("The reviewer ended without a result.");
    patch = [...edited]
      .map((f) =>
        git("ls-files", "--error-unmatch", "--", f).status === 0
          ? git("diff", "--binary", "--", f).stdout
          : git("diff", "--binary", "--no-index", "--", "/dev/null", f).stdout,
      )
      .join("");
    findings = review.findings.filter((f) => {
      if (!f.check || spawnSync("sh", ["-c", f.check]).status !== 0) return true;
      console.error(`Disproved, its check passes: ${f.summary}`);
      return false;
    });
  } finally {
    git("restore", "--worktree", ".");
    git("clean", "-fdq");
  }
  // Written after the clean, which would delete DIR if it were inside the repo.
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "tests.patch"), patch);
  console.log(JSON.stringify({ findings }, null, 2));
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
