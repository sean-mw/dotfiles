import type { Tier } from "./prompts.ts";

export const MARKED = /[._-]cleanup[-_]\d/; // a test file review added, until fold moves it
export type Known = { id: string; text: string }; // a dropped or escalated item, already judged: review raises it again only with new evidence
export type Problem = {
  file: string;
  line?: number;
  summary: string;
  reopens?: { id: string; evidence: string; known?: string }; // a Known item, with what's new. The driver fills known with its text.
};
export type Proven = Problem & { fix: string; check: string; test: string }; // check runs the failing test the test patch adds
export type Unproven = Problem & { reason: string; preexisting?: boolean }; // no test, design notes included
// One reviewer, with no merging of repeats: convergence comes from the worth-fixing rule, not reviewer count.
// Add reviewers back only if a seeded-bug eval or escapes logged to log show misses.
/** Each test patch only adds new MARKED files, and each check fails on today's HEAD. Problems older than the merge-base with the default branch are never proven, since they aren't the branch's to fix. Only changes since base are reviewed. The caller's checkout is untouched. Appends run stats to log. Throws if the reviewer fails. */
export type Review = (opts: { tier: Tier; known: Known[]; base: string; log: string }) => Promise<{ proven: Proven[]; unproven: Unproven[] }>;
