// Tests for home/.claude/lib/ticket/run.ts, with a stand-in agent. Run with
// `bun test/ticket.ts`. Not `bun test`, which won't install pinned imports.
import { mock } from "bun:test";
import { execSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const FIX = "const m = s.length >> 1;\n  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;";
const BUG = "return s[s.length >> 1];";
let act: () => void = () => {};
let calls = 0;
let status = "done";
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: () =>
    (async function* () {
      calls++;
      act();
      yield { type: "result", subtype: "success", session_id: `stub-${calls}`, structured_output: { status, summary: "stub" } };
    })(),
}));
const { main } = await import("../home/.claude/lib/ticket/run.ts");

const sh = (cmd: string) => execSync(cmd, { encoding: "utf8" }).trim();
const fix = () => writeFileSync("lib.js", readFileSync("lib.js", "utf8").replace(BUG, FIX));
const tree = () => sh("git add -A && git write-tree");
let ticket = "";
const base = () => readFileSync(ticket, "utf8").match(/^base: (\w+)$/m)![1];
const runs = () => [...readFileSync(ticket, "utf8").matchAll(/\((\w+)\)$/gm)].map((m) => m[1]);

// A repo with a median bug, a ticket for it, and the reviewer's test as a patch.
function setup(scope = ["lib.js"]) {
  const repo = mkdtempSync(resolve(tmpdir(), "ticket-repo-"));
  const dir = mkdtempSync(resolve(tmpdir(), "ticket-dir-"));
  process.chdir(repo);
  writeFileSync("lib.js", `export function median(xs) {\n  const s = [...xs].sort((a, b) => a - b);\n  ${BUG}\n}\n`);
  sh("git init -q && git add -A && git -c user.name=t -c user.email=t@t commit -qm init");
  writeFileSync("median.check.js", 'import { median } from "./lib.js";\nif (median([4, 1, 3, 2]) !== 2.5) process.exit(1);\n');
  writeFileSync(`${dir}/median.patch`, execSync("git diff --no-index -- /dev/null median.check.js || true", { encoding: "utf8" }));
  sh("rm median.check.js");
  appendFileSync("lib.js", "// author edit\n");
  ticket = `${dir}/T.md`;
  const suite = "for f in *.check.js; do bun $f || exit 1; done; ! grep -q lint-bad lib.js";
  writeFileSync(ticket, `---\ncheck: bun median.check.js\nsuite: "${suite}"\nscope: [${scope.join(", ")}]\ntest: median.patch # the reviewer's test\n---\n# median of an even list\n`);
  calls = 0;
  status = "done";
}

const tests: [string, () => Promise<void>][] = [
  ["a failing attempt is rejected, then a fix passes with the test in", async () => {
    setup();
    act = () => calls > 1 && fix();
    assert((await main([ticket])) === 0);
    assert(runs().join() === "rejected,pass", runs().join());
    assert(readFileSync("lib.js", "utf8").includes(FIX) && readFileSync("median.check.js", "utf8").includes("2.5"));
    assert(readFileSync(ticket, "utf8").includes("# the reviewer's test"), "the comment survives");
  }],
  ["a stop takes out the attempt and the test without retrying", async () => {
    setup();
    status = "stop";
    act = () => appendFileSync("lib.js", "// partial\n");
    assert((await main([ticket])) === 3);
    assert(calls === 1 && tree() === base());
  }],
  ["three rejections leave the tree as it was before the ticket", async () => {
    setup();
    act = () => appendFileSync("lib.js", "// hack\n");
    assert((await main([ticket])) === 1);
    assert(runs().length === 3 && tree() === base());
  }],
  ["a crash takes out the attempt and the test before rethrowing", async () => {
    setup();
    act = () => {
      appendFileSync("lib.js", "// half\n");
      throw new Error("boom");
    };
    assert(await main([ticket]).then(() => false, () => true), "it rethrows");
    assert(tree() === base());
  }],
  ["an edit outside scope is rejected and taken out", async () => {
    setup();
    act = () => {
      fix();
      writeFileSync("other.js", "stray\n");
    };
    assert((await main([ticket])) === 1);
    assert(tree() === base());
  }],
  ["a suite that starts failing is rejected", async () => {
    setup();
    act = () => {
      fix();
      appendFileSync("lib.js", "// lint-bad\n");
    };
    assert((await main([ticket])) === 1);
  }],
  ["a rerun after another ticket restores from base and keeps the author's edit", async () => {
    setup();
    act = () => {
      appendFileSync("lib.js", "// ticket\n");
      fix();
    };
    assert((await main([ticket])) === 0);
    sh("git add -A"); // as the next ticket's run would
    assert((await main([ticket])) === 0);
    const lib = readFileSync("lib.js", "utf8");
    assert(lib.split("// ticket").length === 2 && lib.includes("// author edit"));
  }],
  ["a rerun with a narrower scope still undoes what the last run touched", async () => {
    setup(["lib.js", "extra.js"]);
    act = () => {
      fix();
      writeFileSync("extra.js", "x\n");
    };
    assert((await main([ticket])) === 0);
    writeFileSync(ticket, readFileSync(ticket, "utf8").replace(/^scope: .*$/m, "scope: [lib.js]"));
    act = fix;
    assert((await main([ticket])) === 0);
    assert(sh("ls").split("\n").every((f) => f !== "extra.js"));
  }],
  ["bad arguments print usage", async () => {
    assert((await main([])) === 2 && (await main(["a", "b"])) === 2);
  }],
];

function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
let failed = 0;
for (const [name, fn] of tests) {
  try {
    await fn();
    console.log("pass", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, String(e));
  }
}
process.exit(failed ? 1 : 0);
