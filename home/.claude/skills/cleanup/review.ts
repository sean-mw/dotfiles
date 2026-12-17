import type { Tier } from "../../lib/ticket/ticket.ts";

export const CLEANUP_TEST = /[._-]cleanup[-_]\d/;
export type Known = { id: string; text: string };
export type Problem = {
  file: string;
  line?: number;
  summary: string;
  reopens?: { id: string; evidence: string; known?: string };
};
export type Proven = Problem & { fix: string; check: string; test: string };
export type Unproven = Problem & { reason: string; preexisting?: boolean };
export type Review = (opts: { tier: Tier; known: Known[]; base: string; log: string }) => Promise<{ proven: Proven[]; unproven: Unproven[] }>;

export const review: Review = () => {
  throw new Error("not built");
};
