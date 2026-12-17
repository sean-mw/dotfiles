import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { z } from "zod";
import { ANSWER, type Deps, type Need, Rejected } from "./driver.ts";
import { sandbox } from "../../lib/sandbox/sandbox.ts";
import { runTicket, type Tier } from "../../lib/ticket/ticket.ts";
import { DONE, FIT, SORT } from "./prompts.ts";
import { drive } from "./replay.ts";
import { type Known, review } from "./review.ts";

const USAGE = `usage: cli.ts start DIR --suite CMD [--base REF] [--tier normal|high] [--passes N] [--protected FILE] [--known FILE] [--setup CMD]
       cli.ts next DIR
       cli.ts answer DIR <json | @file>`;

const readKnown = (path: string): Known[] =>
  existsSync(path) ? [...readFileSync(path, "utf8").matchAll(/^- (K\d+) (.*)$/gm)].map(([, id, text]) => ({ id, text })) : [];
const writeKnown = (path: string, known: Known[]) =>
  writeFileSync(path, known.map((k) => `- ${k.id} ${k.text.replace(/\s+/g, " ")}\n`).join(""));

const show = (need: Need) => {
  if (need.kind === "done") return { ...need, instructions: DONE };
  const instructions = need.kind === "sort" ? SORT : need.kind === "fit" ? FIT : need.step.instructions;
  return { ...need, instructions, answer_schema: z.toJSONSchema(ANSWER[need.kind]) };
};

export async function main(args: string[], live: Omit<Deps, "author">, print: (s: string) => void = console.log): Promise<number> {
  const [cmd, dir, ...rest] = args;
  if (!dir || !["start", "next", "answer"].includes(cmd)) return print(USAGE), 2;
  try {
    let input: Parameters<typeof drive>[2] = {};
    if (cmd === "start") {
      const { values } = parseArgs({ args: rest, options: {
        suite: { type: "string" }, base: { type: "string" }, tier: { type: "string", default: "normal" }, passes: { type: "string", default: "3" },
        protected: { type: "string" }, known: { type: "string" }, setup: { type: "string" },
      } });
      const passes = Number(values.passes);
      if (!values.suite || !["normal", "high"].includes(values.tier) || !Number.isInteger(passes) || passes < 1) return print(USAGE), 2;
      const branch = ["origin/HEAD", "main", "master"].find((r) => live.sh(`git rev-parse -q --verify ${r}^{commit}`, ".").ok);
      const ref = values.base ?? (branch && live.git(".", "merge-base", "HEAD", branch));
      if (!ref) throw new Rejected("No --base and no default branch to start from.");
      input = { start: {
        suite: values.suite, tier: values.tier as Tier, passes, base: live.git(".", "rev-parse", "--verify", `${ref}^{commit}`),
        protected: values.protected ? readFileSync(values.protected, "utf8").split("\n").filter(Boolean) : [],
        known: values.known ? readKnown(values.known) : [], log: resolve(dir, "log.jsonl"), ...(values.setup && { setup: values.setup }),
      } };
    } else if (cmd === "answer") {
      if (rest.length !== 1) return print(USAGE), 2;
      input = { answer: JSON.parse(rest[0].startsWith("@") ? readFileSync(rest[0].slice(1), "utf8") : rest[0]) };
    } else if (rest.length) return print(USAGE), 2;
    const need = await drive(dir, live, input);
    if (need.kind === "done") writeKnown(resolve(dir, "known.md"), need.report.known);
    print(JSON.stringify(show(need), null, 2));
    return 0;
  } catch (e) {
    print(e instanceof Error ? e.message : String(e));
    if (String((e as { code?: unknown }).code).startsWith("ERR_PARSE_ARGS")) return 2;
    return e instanceof Rejected || e instanceof SyntaxError ? 1 : 4;
  }
}

if (import.meta.main) process.exit(await main(process.argv.slice(2), { git: sandbox.git, sh: sandbox.sh, review, runTicket }));
