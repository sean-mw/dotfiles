#!/usr/bin/env bun
// Runs an agent on a ticket and holds it to the ticket. The agent can read
// anything but edit only the files in scope and run only the ticket's
// commands. Each attempt is a fresh agent, and the ticket's runs: list links
// every attempt's transcript. A ticket's test: patch goes in before the
// first attempt and comes back out on STOP, FAIL, a crash, SIGINT or SIGTERM. --undo puts the
// ticket's files back as they were before it. See template.md.
import { query } from "@anthropic-ai/claude-agent-sdk@0.3.330";
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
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
// The cwd is git's realpath toplevel, so a path named through a symlink has
// to be resolved too. A file that doesn't exist yet goes by its nearest real
// ancestor.
const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    const up = dirname(p);
    return up === p ? p : resolve(real(up), basename(p));
  }
};
// Literal pathspecs, so a name like app/[id]/page.js isn't a glob.
const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8", env: { ...process.env, GIT_LITERAL_PATHSPECS: "1" } });
// The installed Claude Code, not the SDK's bundled copy.
const claude = Bun.which("claude") ?? undefined;

export async function main(args: string[]): Promise<number> {
  const undo = args[0] === "--undo";
  if (args.length !== (undo ? 2 : 1)) {
    console.error("usage: run.ts [--undo] TICKET");
    return 2;
  }
  const path = resolve(args.at(-1)!);
  const [, head, body] = readFileSync(path, "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
  if (head === undefined) throw new Error(`${path} has no front matter. See template.md.`);
  // Edited as a Document, so comments and keys the schema doesn't know survive save().
  const doc = parseDocument(head);
  const ticket = Ticket.parse(doc.toJS());
  const test = ticket.test && resolve(dirname(path), ticket.test);
  const save = () => {
    // Not set to undefined, which would write null and fail the next parse.
    for (const k of ["base", "touched", "runs"] as const) ticket[k] === undefined ? doc.delete(k) : doc.set(k, ticket[k]);
    writeFileSync(path, `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n${body}`);
  };
  process.chdir(git("rev-parse", "--show-toplevel").stdout.trim());
  // The gate would clean the ticket and its runs away as files outside scope.
  const rel = relative(".", real(path));
  if (!(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))) throw new Error(`${path} is inside the repo. Keep tickets outside it.`);

  // Files changed since the last `git add -A`, including new ones.
  // -z, since otherwise core.quotePath quotes non-ASCII names.
  const changed = () => [...git("diff", "--name-only", "-z").stdout.split("\0"), ...git("ls-files", "-o", "--exclude-standard", "-z").stdout.split("\0")].filter(Boolean);
  // Undoes the attempt: the worktree goes back to the index, which holds
  // everything from before it, plus the test.
  const revert = () => {
    git("restore", "--worktree", "--", ".");
    git("clean", "-fdq");
  };
  // Resolved like the hook's edit paths, so a symlink in scope names its target.
  const scope = new Set(ticket.scope.map((f) => relative(".", real(resolve(f)))));
  // Puts every file the ticket may have changed, its test's included, back as
  // it was in base. Not the index, since later tickets restage it. Then the
  // ticket is out of the tree, so base and touched go too. A stale base would
  // wipe later tickets' changes on the next reset.
  const reset = () => {
    // Otherwise every cat-file below fails and every file gets removed.
    if (git("cat-file", "-e", `${ticket.base}^{tree}`).status !== 0) throw new Error(`base ${ticket.base} isn't a readable tree.`);
    for (const f of new Set([...scope, ...ticket.touched]))
      git("cat-file", "-e", `${ticket.base}:${f}`).status === 0 ? git("restore", `--source=${ticket.base}`, "--worktree", "--", f) : rmSync(f, { force: true });
    ticket.base = undefined;
    ticket.touched = [];
    save();
  };
  // Undoes the ticket: the attempt, then its test.
  const unwind = () => {
    revert();
    reset();
  };
  // The hook keeps the agent's edits in scope, so anything else that changed
  // was written by the check, the suite or an allowed command.
  const tidy = () => {
    for (const f of changed().filter((f) => !scope.has(f)))
      git("cat-file", "-e", `:${f}`).status === 0 ? git("restore", "--worktree", "--", f) : rmSync(f, { force: true });
  };
  const gate = () => {
    const tail = (out: string) => out.trimEnd().split("\n").slice(-20);
    tidy();
    const check = sh(ticket.check);
    const suite = check.ok ? sh(ticket.suite) : check;
    tidy();
    if (!check.ok) return ["The check still fails:", ...tail(check.out)];
    return suite.ok ? [] : ["The suite fails:", ...tail(suite.out)];
  };

  // Scope is enforced in a PreToolUse hook, which runs even for tools the
  // project's settings allow: edits only to files in scope, and only the
  // ticket's exact commands.
  const commands = new Set([ticket.check, ticket.suite, ...ticket.allow]);
  const allowed = (tool: string, input: Record<string, unknown>) =>
    // StructuredOutput is how the SDK returns the reply.
    ["Read", "Grep", "Glob", "StructuredOutput"].includes(tool) ||
    (["Edit", "Write"].includes(tool) && scope.has(relative(".", real(resolve(String(input.file_path)))))) ||
    (tool === "Bash" && commands.has(String(input.command)));
  const deny = {
    hookEventName: "PreToolUse" as const,
    permissionDecision: "deny" as const,
    permissionDecisionReason: "Outside the ticket: edit only files in scope, and run only the check, the suite and allowed commands.",
  };
  const agent = async (prompt: string) => {
    let transcript = "";
    try {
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
                  async (i) => {
                    transcript = i.transcript_path;
                    return i.hook_event_name === "PreToolUse" && !allowed(i.tool_name, i.tool_input as Record<string, unknown>) ? { hookSpecificOutput: deny } : {};
                  },
                ],
              },
            ],
          },
        },
      })) {
        if (m.type === "result") {
          if (m.subtype !== "success") throw new Error(`The agent failed: ${m.subtype}`);
          return { transcript, reply: Reply.parse(m.structured_output) };
        }
      }
      throw new Error("The agent ended without a result.");
    } catch (e) {
      // Linked before main() unwinds, so the failed attempt's transcript isn't lost.
      record(transcript, "error");
      throw e;
    }
  };

  // Renders the transcript beside the ticket, adds the gate's reasons, and
  // links it in the ticket's runs: list.
  const record = (transcript: string, outcome: string, reasons: string[] = []) => {
    const out = `${path.replace(/\.md$/, "")}.run-${ticket.runs.length + 1}.md`;
    if (existsSync(transcript)) spawnSync("uvx", ["-q", "claude-code-log@1.8.0", transcript, "--depth", "tool", "--format", "md", "--compact", "--no-cache", "-o", out]);
    if (!existsSync(out)) writeFileSync(out, `Transcript ${transcript || "path unknown"} not found.\n`);
    if (reasons.length) appendFileSync(out, `\n## Rejected by the gate\n\n${reasons.join("\n")}\n`);
    ticket.runs.push(`${out} (${outcome})`);
    save();
  };

  if (undo) {
    if (ticket.base) reset();
    else console.log(`${path} isn't in the tree, so there's nothing to undo.`);
    return 0;
  }
  // A rerun starts from before the ticket, never on top of an earlier attempt.
  if (ticket.base) reset();
  // Everything so far is the author's or an accepted ticket's. Staging it
  // separates it from what the agent changes.
  // Otherwise base and the index miss the author's edits and revert() wipes them.
  const add = git("add", "-A");
  if (add.status !== 0) throw new Error(`git add -A failed, so nothing ran:\n${add.stderr.trim()}`);
  const tree = git("write-tree");
  if (tree.status !== 0) throw new Error(`git write-tree failed, so nothing ran:\n${tree.stderr.trim()}`);
  const base = tree.stdout.trim();
  if (test) {
    if (git("apply", "--index", test).status !== 0) throw new Error(`${test} doesn't apply to the tree.`);
    // Recorded so reset() still finds them if the ticket's test: changes later.
    // --no-renames, so a rename lists its old path too.
    ticket.touched = git("diff", "--cached", "--name-only", "-z", "--no-renames", base).stdout.split("\0").filter(Boolean);
  }
  ticket.base = base;
  save();

  // A catch doesn't run when a signal kills the process.
  const onSignal = (signal: NodeJS.Signals) => {
    try {
      unwind();
    } catch (e) {
      console.error(e instanceof Error ? e.message : e);
    }
    process.exit(128 + (signal === "SIGINT" ? 2 : 15));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  try {
    let reasons: string[] = [];
    for (let n = 1; n <= TRIES; n++) {
      const { transcript, reply } = await agent(`${readFileSync(path, "utf8")}\n\n${RULES}`).catch((e) => {
        unwind();
        throw e;
      });
      // A stop is the agent following the ticket, so don't retry it.
      if (reply.status === "stop") {
        record(transcript, "stop");
        unwind();
        console.log(`STOP on attempt ${n}\n${reply.summary}`);
        return 3;
      }
      reasons = gate();
      if (!reasons.length) {
        const files = changed();
        ticket.touched = [...new Set([...ticket.touched, ...files])];
        record(transcript, "pass");
        git("add", "-A");
        // No paths would diff the whole tree, test included.
        const diff = files.length ? git("diff", "--cached", ticket.base!, "--", ...files).stdout : "";
        console.log([`PASS on attempt ${n}`, reply.summary, ...(reply.concerns ?? []).map((c) => `Concern: ${c}`), diff].join("\n"));
        return 0;
      }
      record(transcript, "rejected", reasons);
      revert();
    }
    unwind();
    console.log(`FAIL after ${TRIES} attempts. The tree is back as it was before the ticket.\n${reasons.join("\n")}`);
    return 1;
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
