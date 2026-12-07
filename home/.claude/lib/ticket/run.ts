#!/usr/bin/env bun
// Runs an agent on a ticket and holds it to the ticket. The agent can read
// anything but edit only the files in scope and run only the ticket's
// commands. Each attempt is a fresh agent, and the ticket's runs: list links
// every attempt's transcript. A ticket's test: patch goes in before the
// first attempt and comes back out on STOP, FAIL or a crash. See template.md.
import { query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, relative, resolve } from "node:path";
import { parseDocument } from "yaml@2.9.1";
import { z } from "zod@4.6.7";

const Ticket = z.object({
  check: z.string(),
  suite: z.string(),
  scope: z.array(z.string()),
  allow: z.array(z.string()).default([]),
  test: z.string().optional(),
  base: z.string().optional(),
  touched: z.array(z.string()).default([]),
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

const sh = (cmd: string) => {
  // Suites can print far more than spawnSync's 1 MiB default, which would read as a failure.
  const r = spawnSync("sh", ["-c", cmd], { encoding: "utf8", maxBuffer: 1 << 30, timeout: TIMEOUT });
  return { ok: r.status === 0, out: r.stdout + r.stderr + (r.error ? `\n${r.error.message}` : "") };
};
const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8" });
// The installed Claude Code, not the SDK's bundled copy.
const claude = Bun.which("claude") ?? undefined;

export async function main(args: string[]): Promise<number> {
  if (args.length !== 1) {
    console.error("usage: run.ts TICKET");
    return 2;
  }
  const path = resolve(args[0]);
  const [, head, body] = readFileSync(path, "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  if (head === undefined) throw new Error(`${path} has no front matter. See template.md.`);
  // Edited as a Document, so comments and keys the schema doesn't know survive save().
  const doc = parseDocument(head);
  const ticket = Ticket.parse(doc.toJS());
  const test = ticket.test && resolve(dirname(path), ticket.test);
  const save = () => {
    for (const k of ["base", "touched", "runs"] as const) doc.set(k, ticket[k]);
    writeFileSync(path, `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${body}`);
  };
  process.chdir(git("rev-parse", "--show-toplevel").stdout.trim());

  // Files changed since the last `git add -A`, including new ones.
  const changed = () => [...git("diff", "--name-only").stdout.split("\n"), ...git("ls-files", "-o", "--exclude-standard").stdout.split("\n")].filter(Boolean);
  // Undoes the attempt: the worktree goes back to the index, which holds
  // everything from before it, plus the test.
  const revert = () => {
    git("restore", "--worktree", "--", ".");
    git("clean", "-fdq");
  };
  // Undoes the ticket: the attempt, then its test.
  const unwind = () => {
    revert();
    if (test && git("apply", "-R", test).status !== 0) console.error(`Couldn't take out the test from ${test}. Remove it by hand.`);
  };

  const scope = new Set(ticket.scope.map((f) => relative(".", resolve(f))));
  const gate = () => {
    const tail = (out: string) => out.trimEnd().split("\n").slice(-20);
    const outside = changed().filter((f) => !scope.has(f));
    if (outside.length) return ["Files outside scope changed:", ...outside];
    const check = sh(ticket.check);
    if (!check.ok) return ["The check still fails:", ...tail(check.out)];
    const suite = sh(ticket.suite);
    return suite.ok ? [] : ["The suite fails:", ...tail(suite.out)];
  };

  // Scope is enforced in a PreToolUse hook, which runs even for tools the
  // project's settings allow: edits only to files in scope, and only the
  // ticket's exact commands.
  const commands = new Set([ticket.check, ticket.suite, ...ticket.allow]);
  const allowed = (tool: string, input: Record<string, unknown>) =>
    // StructuredOutput is how the SDK returns the reply.
    ["Read", "Grep", "Glob", "StructuredOutput"].includes(tool) ||
    (["Edit", "Write"].includes(tool) && scope.has(relative(".", resolve(String(input.file_path))))) ||
    (tool === "Bash" && commands.has(String(input.command)));
  const deny = {
    hookEventName: "PreToolUse" as const,
    permissionDecision: "deny" as const,
    permissionDecisionReason: "Outside the ticket: edit only files in scope, and run only the check, the suite and allowed commands.",
  };
  const agent = async (prompt: string) => {
    for await (const m of query({
      prompt,
      options: {
        permissionMode: "bypassPermissions",
        allowDangerouslySkipPermissions: true,
        // For the project's CLAUDE.md. Its allow rules can't get past the hook.
        settingSources: ["project"],
        pathToClaudeCodeExecutable: claude,
        outputFormat: { type: "json_schema", schema: z.toJSONSchema(Reply, { target: "draft-7" }) },
        hooks: {
          PreToolUse: [
            {
              onFailure: "block",
              hooks: [
                async (i) =>
                  i.hook_event_name === "PreToolUse" && !allowed(i.tool_name, i.tool_input as Record<string, unknown>) ? { hookSpecificOutput: deny } : {},
              ],
            },
          ],
        },
      },
    })) {
      if (m.type === "result") {
        if (m.subtype !== "success") throw new Error(`The agent failed: ${m.subtype}`);
        return { sid: m.session_id, reply: Reply.parse(m.structured_output) };
      }
    }
    throw new Error("The agent ended without a result.");
  };

  // Renders session sid's transcript beside the ticket, adds the gate's
  // reasons, and links it in the ticket's runs: list.
  const record = (sid: string, outcome: string, reasons: string[] = []) => {
    const out = `${path.replace(/\.md$/, "")}.run-${ticket.runs.length + 1}.md`;
    const projects = resolve(process.env.CLAUDE_CONFIG_DIR ?? resolve(homedir(), ".claude"), "projects");
    const src = (existsSync(projects) ? readdirSync(projects) : []).map((p) => resolve(projects, p, `${sid}.jsonl`)).find(existsSync);
    if (src) spawnSync("uvx", ["-q", "claude-code-log@1.8.0", src, "--depth", "tool", "--format", "md", "--compact", "--no-cache", "-o", out]);
    if (!existsSync(out)) writeFileSync(out, `Transcript for session ${sid} not found.\n`);
    if (reasons.length) appendFileSync(out, `\n## Rejected by the gate\n\n${reasons.join("\n")}\n`);
    ticket.runs.push(`${out} (${outcome})`);
    save();
  };

  // A rerun starts from before the ticket, never on top of an earlier
  // attempt. It restores from base, since later tickets restage the index.
  if (ticket.base)
    for (const f of new Set([...scope, ...ticket.touched]))
      git("cat-file", "-e", `${ticket.base}:${f}`).status === 0 ? git("restore", `--source=${ticket.base}`, "--worktree", "--", f) : rmSync(f, { force: true });
  // Everything so far is the author's or an accepted ticket's. Staging it
  // separates it from what the agent changes.
  git("add", "-A");
  if (!ticket.base) {
    ticket.base = git("write-tree").stdout.trim();
    save();
  }
  // On a rerun the test is usually still in, maybe edited by the author.
  if (test && git("apply", "--check", test).status === 0) git("apply", test);
  git("add", "-A");

  let reasons: string[] = [];
  for (let n = 1; n <= TRIES; n++) {
    const { sid, reply } = await agent(`${readFileSync(path, "utf8")}\n\n${RULES}`).catch((e) => {
      unwind();
      throw e;
    });
    // A stop is the agent following the ticket, so don't retry it.
    if (reply.status === "stop") {
      record(sid, "stop");
      unwind();
      console.log(`STOP on attempt ${n}\n${reply.summary}`);
      return 3;
    }
    reasons = gate();
    if (!reasons.length) {
      const files = changed();
      ticket.touched = [...new Set([...ticket.touched, ...files])];
      record(sid, "pass");
      const diff = files.map((f) => git("diff", "--", f).stdout || git("diff", "--no-index", "--", "/dev/null", f).stdout).join("");
      console.log([`PASS on attempt ${n}`, reply.summary, ...(reply.concerns ?? []).map((c) => `Concern: ${c}`), diff].join("\n"));
      return 0;
    }
    record(sid, "rejected", reasons);
    revert();
  }
  unwind();
  console.log(`FAIL after ${TRIES} attempts. The tree is back as it was before the ticket.\n${reasons.join("\n")}`);
  return 1;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
