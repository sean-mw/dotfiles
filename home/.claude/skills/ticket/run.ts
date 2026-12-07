#!/usr/bin/env bun
// Runs an agent on a ticket and holds it to the ticket. The agent can read
// anything but edit only the files in scope and run only the ticket's
// commands. Each attempt is a fresh agent, and the ticket's runs: list links
// every attempt's transcript. See template.md.
import { query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { parse, stringify } from "yaml@2.9.1";
import { z } from "zod@4.6.7";

const Ticket = z.object({
  check: z.string(),
  suite: z.string(),
  scope: z.array(z.string()),
  allow: z.array(z.string()).default([]),
  runs: z.array(z.string()).default([]),
});
const Reply = z.object({
  status: z.enum(["done", "stop"]).describe("stop: the clean change needs something outside scope, or the check looks wrong."),
  summary: z.string().describe("What you changed, or if you stopped, what should change instead."),
  concerns: z.array(z.string()).optional().describe("A better approach than the one the ticket asks for, if you see one."),
});
const TRIES = 3;
const SKIPS = /\.skip\(|(^|[^A-Za-z_])x(it|describe)\(|pytest\.mark\.(skip|xfail)|\|\| *true|eslint-disable|# *noqa|type: *ignore|@ts-(ignore|expect-error|nocheck)|#\[ignore\]|t\.Skip\(|shellcheck disable/;
const RULES = "Make the check pass without editing it, and keep the suite green. Fix causes, not symptoms: no special cases, hardcoded values or skipped checks. You can read any file, edit or create only the files in scope, and run only the check, the suite and the allowed commands, one at a time. If the clean change needs something outside scope, or the check itself looks wrong, stop and say what should change instead of working around it. runs: links earlier attempts' transcripts. Read them before repeating an approach.";

const sh = (cmd: string) => {
  const r = spawnSync("sh", ["-c", cmd], { encoding: "utf8" });
  return { ok: r.status === 0, out: r.stdout + r.stderr };
};
const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8" });
// The installed Claude Code, not the SDK's bundled copy.
const claude = Bun.which("claude") ?? undefined;

export async function main(args: string[]): Promise<number> {
  const [cmd, file] = args.length === 1 ? ["run", args[0]] : args;
  if (args.length > 2 || !file || !["run", "undo"].includes(cmd)) {
    console.error("usage: run.ts TICKET | run.ts undo TICKET");
    return 2;
  }
  const path = resolve(file);
  const [, head, body] = readFileSync(path, "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  if (head === undefined) throw new Error(`${path} has no front matter. See template.md.`);
  const ticket = Ticket.parse(parse(head));
  process.chdir(git("rev-parse", "--show-toplevel").stdout.trim());

  const tracked = (f: string) => git("ls-files", "--error-unmatch", "--", f).status === 0;
  // The agent's changes: scope files against the index, plus new files.
  const diffs = () =>
    ticket.scope
      .map((f) => (tracked(f) ? git("diff", "--", f).stdout : existsSync(f) ? git("diff", "--no-index", "--", "/dev/null", f).stdout : ""))
      .join("");
  // Puts the scope files back as they were before the ticket.
  const revert = () => ticket.scope.forEach((f) => (tracked(f) ? git("restore", "--worktree", "--", f) : rmSync(f, { force: true })));
  // Failure lines with numbers stripped, so timings don't count as new failures.
  const failures = (out: string) => new Set(out.split("\n").filter((l) => /fail|error/i.test(l)).map((l) => l.replace(/[0-9][0-9.]*/g, "")));

  const gate = (before: { ok: boolean; failures: Set<string> }) => {
    const reasons: string[] = [];
    const skips = diffs().split("\n").filter((l) => /^\+[^+]/.test(l) && SKIPS.test(l));
    if (skips.length) reasons.push("Added lines that skip or silence a check:", ...skips);
    const check = sh(ticket.check);
    if (!check.ok) reasons.push("The check still fails:", ...check.out.trimEnd().split("\n").slice(-20));
    const suite = sh(ticket.suite);
    if (!suite.ok && before.ok) reasons.push("The suite now fails:", ...suite.out.trimEnd().split("\n").slice(-20));
    if (!suite.ok && !before.ok) {
      const added = [...failures(suite.out)].filter((l) => !before.failures.has(l));
      if (added.length) reasons.push("New failures in the suite:", ...added);
    }
    return reasons;
  };

  // Scope is enforced here, in code: edits only to files in scope, and only
  // the ticket's exact commands.
  const commands = new Set([ticket.check, ticket.suite, ...ticket.allow]);
  const inScope = new Set(ticket.scope.map((f) => resolve(f)));
  const agent = async (prompt: string) => {
    for await (const m of query({
      prompt,
      options: {
        permissionMode: "default",
        // Project settings only, so the user's allow rules can't widen scope.
        settingSources: ["project"],
        pathToClaudeCodeExecutable: claude,
        outputFormat: { type: "json_schema", schema: z.toJSONSchema(Reply, { target: "draft-7" }) },
        canUseTool: async (tool, input) => {
          const ok =
            ["Read", "Grep", "Glob"].includes(tool) ||
            (["Edit", "Write"].includes(tool) && inScope.has(resolve(String(input.file_path)))) ||
            (tool === "Bash" && commands.has(String(input.command)));
          return ok
            ? { behavior: "allow", updatedInput: input }
            : { behavior: "deny", message: "Outside the ticket: edit only files in scope, and run only the check, the suite and allowed commands." };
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
    writeFileSync(path, `---\n${stringify(ticket, { lineWidth: 0 }).trimEnd()}\n---\n${body}`);
  };

  if (cmd === "undo") {
    revert();
    return 0;
  }
  // A rerun starts from before the ticket, never on top of a rejected change.
  if (ticket.runs.length) revert();
  // Everything so far is the author's or an accepted ticket's. Staging it
  // separates it from what the agent changes.
  git("add", "-A");
  const suite = sh(ticket.suite);
  const baseline = { ok: suite.ok, failures: failures(suite.out) };
  let reasons: string[] = [];
  for (let n = 1; n <= TRIES; n++) {
    // A crashed attempt must not leave half-done edits for the next run to stage.
    const { sid, reply } = await agent(`${readFileSync(path, "utf8")}\n\n${RULES}`).catch((e) => {
      revert();
      throw e;
    });
    // A stop is the agent following the ticket, so don't retry it.
    if (reply.status === "stop") {
      record(sid, "stop");
      revert();
      console.log(`STOP on attempt ${n}\n${reply.summary}`);
      return 3;
    }
    reasons = gate(baseline);
    if (!reasons.length) {
      record(sid, "pass");
      console.log([`PASS on attempt ${n}`, reply.summary, ...(reply.concerns ?? []).map((c) => `Concern: ${c}`), diffs()].join("\n"));
      return 0;
    }
    record(sid, "rejected", reasons);
    revert();
  }
  console.log(`FAIL after ${TRIES} attempts. The scope files are back as they were.\n${reasons.join("\n")}`);
  return 1;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
