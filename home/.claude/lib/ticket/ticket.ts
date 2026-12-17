export type Tier = "normal" | "high";
/** title is the commit subject. test is a patch adding the failing test. */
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
/** A pass is one commit on base that touches only scope (minus deny) and the test, and passes check and suite. */
export type RunTicket = (t: Ticket) => Promise<TicketResult>;

export const under = (f: string, paths: string[] = []) => paths.some((p) => f === p || f.startsWith(`${p.replace(/\/$/, "")}/`));

export const runTicket: RunTicket = () => {
  throw new Error("not built");
};
