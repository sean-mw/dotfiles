import type { Tier } from "./prompts.ts";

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
export type RunTicket = (t: Ticket) => Promise<TicketResult>;
