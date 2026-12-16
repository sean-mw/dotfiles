import type { Tier } from "./prompts.ts";

// One fix for proven findings that share a cause, made by an agent in a fresh worktree and gated by their tests and the suite.
export type Ticket = {
  title: string; // becomes the commit subject, so it names the fix
  task: string;
  scope: string[]; // the only files the agent may edit
  deny?: string[]; // protected paths, never editable even if scope matches
  check: string; // a command that must pass: the problem is fixed
  suite: string; // must pass: nothing else broke
  test?: string; // a patch adding the failing test, applied before the agent starts
  tier: Tier;
  base: string;
  setup?: string;
};
export type TicketResult =
  | { status: "pass"; sha: string; concerns: string[] }
  | { status: "stop"; proposal: string } // the agent says the ticket is wrong
  | { status: "fail"; reasons: string[] }; // 3 tries, the gate never passed
/** A pass commit's parent is base. It changes only scope files outside deny, plus the test's files, keeps the test exactly as given, and check and suite both pass on it alone. Throws on a setup or agent crash. */
export type RunTicket = (t: Ticket) => Promise<TicketResult>;
