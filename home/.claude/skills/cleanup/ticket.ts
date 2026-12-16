import type { Tier } from "./prompts.ts";

/** title becomes the commit subject. test is a patch that adds the failing test, applied before the agent starts. */
export type Ticket = {
  title: string;
  task: string;
  scope: string[];
  deny?: string[];
  check: string;
  suite: string;
  test?: string;
  tier: Tier;
  base: string;
  setup?: string;
};
export type TicketResult =
  | { status: "pass"; sha: string; concerns: string[] }
  | { status: "stop"; proposal: string }
  | { status: "fail"; reasons: string[] };
/** A pass is one commit on base that changes only scope files outside deny, plus the test as given, and passes check and suite. */
export type RunTicket = (t: Ticket) => Promise<TicketResult>;
