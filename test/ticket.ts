// Tests for home/.claude/lib/ticket/run.ts, with a stand-in agent. Run with
// `bun test/ticket.ts`. Not `bun test`, which won't install pinned imports.
import { mock } from "bun:test";
import { execSync, spawn } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const FIX = "const m = s.length >> 1;\n  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;";
const BUG = "return s[s.length >> 1];";
let act: (options: any) => unknown = () => {};
let calls = 0;
let status = "done";
let subtype = "success";
mock.module("@anthropic-ai/claude-agent-sdk@0.3.330", () => ({
  query: ({ options }: any) =>
    (async function* () {
      calls++;
      await act(options);
      yield { type: "result", subtype, session_id: `stub-${calls}`, structured_output: { status, summary: "stub" } };
    })(),
}));
const { main } = await import("../home/.claude/lib/ticket/run.ts");

const sh = (cmd: string) => execSync(cmd, { encoding: "utf8" }).trim();
const fix = () => writeFileSync("lib.js", readFileSync("lib.js", "utf8").replace(BUG, FIX));
const tree = () => sh("git add -A && git write-tree");
let ticket = "";
const runs = () => [...readFileSync(ticket, "utf8").matchAll(/\((\w+)\)$/gm)].map((m) => m[1]);

// A repo with a median bug, a ticket for it, and the reviewer's test as a patch.
// Returns the tree before the ticket.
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
  subtype = "success";
  act = () => {};
  return tree();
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
    const before = setup();
    status = "stop";
    act = () => appendFileSync("lib.js", "// partial\n");
    assert((await main([ticket])) === 3);
    assert(calls === 1 && tree() === before);
  }],
  ["three rejections leave the tree as it was before the ticket", async () => {
    const before = setup();
    act = () => appendFileSync("lib.js", "// hack\n");
    assert((await main([ticket])) === 1);
    assert(runs().length === 3 && tree() === before);
  }],
  ["a crash takes out the attempt and the test before rethrowing", async () => {
    const before = setup();
    act = () => {
      appendFileSync("lib.js", "// half\n");
      throw new Error("boom");
    };
    assert(await main([ticket]).then(() => false, () => true), "it rethrows");
    assert(tree() === before);
  }],
  ["files the agent or the suite write outside scope are put back", async () => {
    setup();
    writeFileSync(ticket, readFileSync(ticket, "utf8").replace(/^suite: "/m, 'suite: "echo log > suite.log; '));
    act = () => {
      fix();
      writeFileSync("other.js", "stray\n");
      writeFileSync("suite.log", "from the agent's suite run\n");
    };
    assert((await main([ticket])) === 0);
    assert(!existsSync("other.js") && !existsSync("suite.log"));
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
  ["--undo after a pass puts the tree back as it was before the ticket", async () => {
    const before = setup(["lib.js", "extra.js"]);
    act = () => {
      fix();
      writeFileSync("extra.js", "x\n");
    };
    assert((await main([ticket])) === 0);
    assert((await main(["--undo", ticket])) === 0);
    assert(tree() === before);
    assert((await main(["--undo", ticket])) === 0, "a second undo has nothing to undo");
  }],
  ["a rerun after a stop keeps another ticket's later change", async () => {
    setup();
    status = "stop";
    assert((await main([ticket])) === 3);
    appendFileSync("lib.js", "// ticket B\n");
    sh("git add -A"); // B passed and the next run staged it
    assert((await main([ticket])) === 3);
    assert(readFileSync("lib.js", "utf8").includes("// ticket B"));
  }],
  ["--undo takes the test out even after test: is dropped", async () => {
    setup();
    act = fix;
    assert((await main([ticket])) === 0);
    writeFileSync(ticket, readFileSync(ticket, "utf8").replace(/^test: .*\n/m, ""));
    assert((await main(["--undo", ticket])) === 0);
    assert(!existsSync("median.check.js"));
  }],
  ["--undo with an unreadable base deletes nothing", async () => {
    setup();
    writeFileSync(ticket, readFileSync(ticket, "utf8").replace(/^---\n/, `---\nbase: ${"a".repeat(40)}\n`));
    assert(await main(["--undo", ticket]).then(() => false, () => true), "it throws");
    assert(existsSync("lib.js"));
  }],
  ["an edit to a non-ASCII file in scope passes the gate", async () => {
    setup(["lib.js", "café.js"]);
    act = () => {
      fix();
      writeFileSync("café.js", "x\n");
    };
    assert((await main([ticket])) === 0, runs().join());
  }],
  ["a pass that changes nothing prints no diff", async () => {
    setup();
    fix(); // already fixed, so the agent has nothing to do
    let out = "";
    const log = console.log;
    console.log = (...a: unknown[]) => void (out += a.join(" "));
    try {
      assert((await main([ticket])) === 0);
    } finally {
      console.log = log;
    }
    assert(!out.includes("median.check.js"), out);
  }],
  ["a stop after a test that renames a file puts the old name back", async () => {
    setup();
    writeFileSync("median.check.js", "process.exit(1);\n");
    sh("git add -A && git -c user.name=t -c user.email=t@t commit -qm old-test && git mv median.check.js renamed.check.js");
    writeFileSync(ticket.replace("T.md", "median.patch"), sh("git diff --cached -M") + "\n");
    sh("git reset -q --hard");
    status = "stop";
    assert((await main([ticket])) === 3);
    assert(existsSync("median.check.js") && !existsSync("renamed.check.js"));
  }],
  ["a failed git add leaves the author's unstaged edit", async () => {
    setup();
    writeFileSync("unreadable", "x\n");
    chmodSync("unreadable", 0); // makes git add -A fail
    assert(await main([ticket]).then(() => false, () => true), "it throws");
    assert(readFileSync("lib.js", "utf8").includes("// author edit"));
  }],
  ["an edit named through a symlink to the repo is in scope", async () => {
    setup();
    const link = resolve(mkdtempSync(resolve(tmpdir(), "ticket-link-")), "repo");
    symlinkSync(process.cwd(), link);
    let decision: unknown;
    act = async (options) => {
      const r = await options.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: `${link}/lib.js` }, transcript_path: "" });
      decision = r.hookSpecificOutput?.permissionDecision;
    };
    status = "stop";
    assert((await main([ticket])) === 3);
    assert(decision === undefined, String(decision));
  }],
  ["a ticket inside the repo is refused", async () => {
    setup();
    writeFileSync("T.md", readFileSync(ticket, "utf8"));
    writeFileSync("median.patch", readFileSync(ticket.replace("T.md", "median.patch")));
    status = "stop";
    assert(await main([resolve("T.md")]).then(() => false, () => true), "it throws");
  }],
  ["a SIGTERM mid-attempt takes the test back out", async () => {
    const before = setup();
    const ready = resolve(ticket, "../ready");
    const child = spawn("bun", [import.meta.path, process.cwd(), ticket], { env: { ...process.env, HANG: ready }, stdio: "inherit" });
    for (let i = 0; i < 600 && !existsSync(ready); i++) Bun.sleepSync(100);
    assert(existsSync(ready), "the child never reached the agent");
    child.kill("SIGTERM");
    await new Promise((r) => child.on("exit", r));
    assert(tree() === before, sh("git status --porcelain"));
  }],
  ["an edit to a symlink in scope is allowed", async () => {
    setup(["link.js"]);
    symlinkSync("lib.js", "link.js");
    let decision: unknown;
    act = async (options) => {
      const r = await options.hooks.PreToolUse[0].hooks[0]({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: resolve("link.js") }, transcript_path: "" });
      decision = r.hookSpecificOutput?.permissionDecision;
    };
    status = "stop";
    assert((await main([ticket])) === 3);
    assert(decision === undefined, String(decision));
  }],
  ["--undo restores a path with brackets and no file it happens to match", async () => {
    setup(["lib.js", '"app/[id]/page.js"']);
    for (const d of ["app/[id]", "app/i"]) {
      mkdirSync(d, { recursive: true });
      writeFileSync(`${d}/page.js`, "base\n");
    }
    act = fix;
    assert((await main([ticket])) === 0);
    writeFileSync("app/i/page.js", "a later ticket\n");
    sh("git add -A");
    assert((await main(["--undo", ticket])) === 0);
    const page = existsSync("app/i/page.js") ? readFileSync("app/i/page.js", "utf8") : "deleted";
    assert(page === "a later ticket\n", page);
  }],
  ["an attempt that ends in an SDK error is still linked in runs:", async () => {
    setup();
    subtype = "error_max_turns";
    assert(await main([ticket]).then(() => false, () => true), "it throws");
    assert(runs().length === 1, readFileSync(ticket, "utf8"));
  }],
  ["a ticket in a repo directory whose name starts with .. is refused", async () => {
    setup();
    mkdirSync("..scratch");
    writeFileSync("..scratch/T.md", readFileSync(ticket, "utf8"));
    writeFileSync("..scratch/median.patch", readFileSync(resolve(ticket, "../median.patch")));
    status = "stop";
    assert(await main([resolve("..scratch/T.md")]).then(() => false, () => true), "it throws");
  }],
  ["bad arguments print usage", async () => {
    assert((await main([])) === 2 && (await main(["a", "b"])) === 2 && (await main(["--undo"])) === 2);
  }],
];

function assert(ok: unknown, msg = "assertion failed"): asserts ok {
  if (!ok) throw new Error(msg);
}
if (process.env.HANG) {
  // The child of the SIGTERM test: an agent that edits and never returns.
  process.chdir(process.argv[2]);
  ticket = process.argv[3];
  act = () => {
    appendFileSync("lib.js", "// half\n");
    writeFileSync(process.env.HANG!, "");
    return new Promise(() => setInterval(() => {}, 1000));
  };
  await main([ticket]);
} else {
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
}
