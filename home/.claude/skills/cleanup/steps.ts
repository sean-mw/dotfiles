import { FOLD, SIMPLIFY } from "./prompts.ts";
import { CLEANUP_TEST } from "./review.ts";

export type Git = (...args: string[]) => string;
export type AuthorStep = {
  name: string;
  when: "start" | "each pass";
  instructions: string;
  needed?: (git: Git) => boolean;
  reject?: (git: Git) => string | null;
};

const marked = (git: Git) => {
  const gone = new Set(git("ls-files", "-z", "-d").split("\0"));
  return git("ls-files", "-z", "-co", "--exclude-standard").split("\0").filter((f) => CLEANUP_TEST.test(f) && !gone.has(f));
};
export const STEPS: AuthorStep[] = [
  { name: "Simplify the branch", when: "start", instructions: SIMPLIFY },
  {
    name: "Fold the cleanup tests into the suite",
    when: "each pass",
    instructions: FOLD,
    needed: (git) => marked(git).length > 0,
    reject: (git) => {
      const m = marked(git);
      return m.length ? `Marked test files remain: ${m.join(", ")}` : null;
    },
  },
];
