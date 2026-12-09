#!/usr/bin/env bun
// Runs an agent on a ticket in a disposable git worktree. The agent can read
// anything but edit only the files in scope and run only the ticket's commands.
// Each attempt is a fresh agent on base plus the test patch, linked in runs:.
// A PASS is a commit on base for the caller to cherry-pick. See template.md.
import { type HookCallback, query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, relative, resolve } from "node:path";
import { parseDocument } from "yaml@2.9.1";
import { z } from "zod@4.6.7";

const Ticket = z.object({
  check: z.string(),
  suite: z.string(),
  scope: z.array(z.string()),
  allow: z.array(z.string()).default([]),
  test: z.string().optional(),
  base: z.string(),
  setup: z.string().optional(),
  minutes: z.number().default(30),
  runs: z.array(z.string()).default([]),
});
const Reply = z.object({
  status: z.enum(["done", "stop"]).describe("stop: the clean change needs something outside scope, or the check looks wrong."),
  summary: z.string().describe("What you changed, or if you stopped, what should change instead."),
  concerns: z.array(z.string()).optional().describe("A better approach than the one the ticket asks for, if you see one."),
});
const TRIES = 3;
const TIMEOUT = 10 * 60 * 1000;
const RULES = "Make the check pass without editing it, and keep the suite green. Fix causes, not symptoms: no special cases, hardcoded values or skipped checks. You can read any file, edit or create only the files in scope, and run only the check, the suite and the allowed commands, one at a time. If the clean change needs something outside scope, or the check itself looks wrong, stop and say what should change instead of working around it. runs: links earlier attempts' transcripts. Read them before repeating an approach.";

const sh = (cmd: string, cwd: string) => {
  // Suites can print far more than spawnSync's 1 MiB default, which would read as a failure.
  const r = spawnSync("sh", ["-c", cmd], { cwd, encoding: "utf8", maxBuffer: 1 << 30, timeout: TIMEOUT });
  return { ok: r.status === 0, out: r.stdout + r.stderr + (r.error ? `\n${r.error.message}` : "") };
};
// Literal pathspecs, so a name like app/[id]/page.js isn't a glob.
const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_LITERAL_PATHSPECS: "1" } });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}:\n${r.stderr.trim()}`);
  return r.stdout;
};
// A file that doesn't exist yet goes by its nearest real ancestor.
const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    const up = dirname(p);
    return up === p ? p : resolve(real(up), basename(p));
  }
};
// A linked worktree of this repo, never the caller's own checkout.
const linked = (dir: string) => {
  const wt = real(resolve(dir));
  const [, ...others] = git(".", "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => real(l.slice(9)));
  if (!others.includes(wt) || wt === real(git(".", "rev-parse", "--show-toplevel").trim())) throw new Error(`${dir} isn't a disposable worktree of this repo.`);
  return wt;
};
// The installed Claude Code, not the SDK's bundled copy.
const claude = Bun.which("claude") ?? undefined;

export async function main(args: string[]): Promise<number> {
  if (args[0] === "--clean" && args.length === 2) {
    git(".", "worktree", "remove", "--force", linked(args[1]));
    return 0;
  }
  const reuse = args[0] === "--worktree" && args.length === 3;
  if (!reuse && (args.length !== 1 || args[0].startsWith("--"))) {
    console.error("usage: run.ts [--worktree DIR] TICKET\n       run.ts --clean DIR\nexits 0 PASS, 1 FAIL, 3 STOP, 4 crash");
    return 2;
  }
  const path = resolve(args.at(-1)!);
  const [, head, body] = readFileSync(path, "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  if (head === undefined) throw new Error(`${path} has no front matter. See template.md.`);
  const title = body.match(/^# (.+)$/m)?.[1];
  if (!title) throw new Error(`${path} has no # title for the commit message.`);
  // Edited as a Document, so comments and keys the schema doesn't know survive.
  const doc = parseDocument(head);
  const ticket = Ticket.parse(doc.toJS());
  const patch = ticket.test && resolve(dirname(path), ticket.test);
  const base = git(".", "rev-parse", "--verify", `${ticket.base}^{commit}`).trim();

  const wt = reuse ? linked(args[1]) : realpathSync(mkdtempSync(resolve(tmpdir(), "ticket-")));
  if (!reuse) git(".", "worktree", "add", "-q", "--detach", wt, base);
  // Reuse skips setup, so a worktree is only offered for reuse once setup has passed.
  if (!reuse && ticket.setup) {
    const r = sh(ticket.setup, wt);
    if (!r.ok) {
      git(".", "worktree", "remove", "--force", wt);
      throw new Error(`setup failed:\n${r.out}`);
    }
  }
  console.log(`worktree ${wt}`);
  // No -x, so ignored dependency folders stay warm.
  const reset = (ref: string) => {
    git(wt, "checkout", "-qf", "--detach", ref);
    git(wt, "clean", "-fdq");
  };
  const fresh = () => {
    reset(base);
    if (patch) git(wt, "apply", patch);
  };
  // Changes from base, untracked files included. -z, since otherwise core.quotePath quotes non-ASCII names.
  const changed = () =>
    [...git(wt, "diff", "--name-only", "-z", "--no-renames", base).split("\0"), ...git(wt, "ls-files", "-o", "--exclude-standard", "-z").split("\0")].filter(Boolean);
  fresh();
  const tests = new Set(changed());
  // Resolved through symlinks on both sides, so a symlink in scope names its target.
  const rel = (p: string) => relative(wt, real(resolve(wt, p)));
  const scope = ticket.scope.map(rel);
  const inScope = (f: string) => !f.startsWith("..") && scope.some((e) => f === e || f.startsWith(`${e}/`) || new Bun.Glob(e).match(f));

  // Renders the transcript beside the ticket, adds the gate's reasons, and links it in runs:.
  const record = (transcript: string, outcome: string, reasons: string[] = []) => {
    const out = `${path.replace(/\.md$/, "")}.run-${ticket.runs.length + 1}.md`;
    if (existsSync(transcript)) spawnSync("uvx", ["-q", "claude-code-log@1.8.0", transcript, "--depth", "tool", "--format", "md", "--compact", "--no-cache", "-o", out]);
    if (!existsSync(out)) writeFileSync(out, `Transcript ${transcript || "path unknown"} not found.\n`);
    if (reasons.length) appendFileSync(out, `\n## Rejected by the gate\n\n${reasons.join("\n")}\n`);
    ticket.runs.push(`${out} (${outcome})`);
    doc.set("runs", ticket.runs);
    writeFileSync(path, `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${body}`);
  };
  const gate = () => {
    const tail = (out: string) => out.trimEnd().split("\n").slice(-20);
    // The test proves the defect, so the commit must keep it as the patch wrote it.
    if (patch && spawnSync("git", ["apply", "--check", "-R", patch], { cwd: wt }).status !== 0) return ["The test files differ from the test patch."];
    const check = sh(ticket.check, wt);
    if (!check.ok) return ["The check still fails:", ...tail(check.out)];
    const suite = sh(ticket.suite, wt);
    return suite.ok ? [] : ["The suite fails:", ...tail(suite.out)];
  };

  // A PreToolUse hook runs even for tools the project's settings allow.
  const commands = new Set([ticket.check, ticket.suite, ...ticket.allow]);
  const allowed = (tool: string, input: Record<string, unknown>) =>
    // StructuredOutput is how the SDK returns the reply.
    ["Read", "Grep", "Glob", "StructuredOutput"].includes(tool) ||
    (["Edit", "Write"].includes(tool) && inScope(rel(String(input.file_path)))) ||
    (tool === "Bash" && commands.has(String(input.command)));
  let transcript = "";
  const hook: HookCallback = async (i) => {
    transcript = i.transcript_path;
    if (i.hook_event_name !== "PreToolUse" || allowed(i.tool_name, i.tool_input as Record<string, unknown>)) return {};
    const reason = "Outside the ticket: edit only files in scope, and run only the check, the suite and allowed commands.";
    return { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } };
  };
  const agent = async () => {
    transcript = "";
    const abortController = new AbortController();
    const timer = setTimeout(() => abortController.abort(), ticket.minutes * 60_000);
    try {
      for await (const m of query({
        prompt: `${readFileSync(path, "utf8")}\n\n${RULES}`,
        options: {
          cwd: wt,
          abortController,
          permissionMode: "bypassPermissions",
          allowDangerouslySkipPermissions: true,
          // For the project's CLAUDE.md. Its allow rules can't get past the hook.
          settingSources: ["project"],
          pathToClaudeCodeExecutable: claude,
          outputFormat: { type: "json_schema", schema: z.toJSONSchema(Reply, { target: "draft-7" }) },
          hooks: { PreToolUse: [{ onFailure: "block", hooks: [hook] }] },
        },
      })) {
        if (m.type === "result") {
          if (m.subtype !== "success") throw new Error(`The agent failed: ${m.subtype}`);
          return { transcript, reply: Reply.parse(m.structured_output) };
        }
      }
      throw new Error("The agent ended without a result.");
    } catch (e) {
      if (abortController.signal.aborted) return { transcript, reply: undefined };
      record(transcript, "error");
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };

  let reasons: string[] = [];
  let sha = "";
  for (let n = 1; n <= TRIES; n++) {
    if (n > 1) fresh();
    const { transcript, reply } = await agent();
    if (!reply) {
      reasons = [`The agent ran out of time after ${ticket.minutes} minutes.`];
      record(transcript, "timeout", reasons);
      continue;
    }
    // A stop is the agent following the ticket, so don't retry it.
    if (reply.status === "stop") {
      record(transcript, "stop");
      console.log(`STOP on attempt ${n}\n${reply.summary}`);
      return 3;
    }
    // The gate judges the commit alone, without what was written outside scope.
    const files = changed().filter((f) => tests.has(f) || inScope(f));
    reasons = ["Nothing in scope changed."];
    // The test patch alone isn't an attempt.
    if (!files.every((f) => tests.has(f))) {
      git(wt, "add", "-A", "--", ...files);
      // The gate is the verification, so the user's hooks and signing mustn't decide this commit.
      git(wt, "-c", "commit.gpgsign=false", "commit", "--no-verify", "-q", "-m", title);
      sha = git(wt, "rev-parse", "HEAD").trim();
      reset(sha);
      reasons = gate();
    }
    if (!reasons.length) {
      record(transcript, "pass");
      console.log([`PASS ${sha}`, reply.summary, ...(reply.concerns ?? []).map((c) => `Concern: ${c}`)].join("\n"));
      return 0;
    }
    record(transcript, "rejected", reasons);
  }
  console.log(`FAIL after ${TRIES} attempts\n${reasons.join("\n")}`);
  return 1;
}

if (import.meta.main)
  process.exit(
    await main(process.argv.slice(2)).catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      return 4;
    }),
  );
