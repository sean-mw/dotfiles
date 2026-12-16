// The author steps the driver runs. Each one is an AuthorStep (contracts.ts).
import { type AuthorStep, type Git, MARKED } from "./contracts.ts";
import { FOLD, SIMPLIFY } from "./prompts.ts";

const marked = (git: Git) => {
  const gone = new Set(git("ls-files", "-z", "-d").split("\0"));
  return git("ls-files", "-z", "-co", "--exclude-standard").split("\0").filter((f) => MARKED.test(f) && !gone.has(f));
};
export const STEPS: AuthorStep[] = [
  { name: "Simplify the branch", when: "start", instructions: SIMPLIFY },
  {
    name: "Fold the cleanup tests into the suite",
    when: "each pass",
    instructions: FOLD,
    needed: (git) => marked(git).length > 0,
    verify: (git) => {
      const m = marked(git);
      return m.length ? `Marked test files remain: ${m.join(", ")}` : null;
    },
  },
];
