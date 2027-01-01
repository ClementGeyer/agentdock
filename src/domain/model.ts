export type Stage = "attention" | "coding" | "review" | "queued" | "merged" | "backlog";

export type CheckState = "passed" | "failed" | "running";

export interface Check {
  name: string;
  state: CheckState;
  url: string | null;
}

export interface Progress {
  done: number;
  total: number;
  current: string | null;
}

export interface Agent {
  name: string;
  /** Only when GitHub says it. */
  model: string | null;
  /** The effort level configured for Claude, e.g. "xhigh". Null when there is none, and for any other AI. */
  effort: string | null;
}

export interface Person {
  /** Their account on GitHub, which tells apart two people with the same name. */
  login: string;
  /** What the dock calls them: "You", "Sarah", or the login when there is no name. */
  name: string;
}

/** One line of the dock: an issue followed to its merge, or a pull request without an issue. */
export interface Item {
  key: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  stage: Stage;
  /** Something failed or waits for a runner, as opposed to a question waiting for an answer. */
  broken: boolean;
  /** Short state in words, e.g. "Checks running". */
  status: string;
  /** Why it is in this state, when that helps. */
  detail: string | null;
  since: string;
  /** The AI on the task. Null for a person, or when unknown. */
  agent: Agent | null;
  progress: Progress | null;
  pull: { number: number; url: string } | null;
  checks: Check[];
  /** The run behind the state: Claude's while it codes or when it failed, the queued one when it waits for a runner. */
  runUrl: string | null;
  /** Who did it, or launched the AI on it. Null when GitHub names nobody. */
  person?: Person | null;
  // Nothing sets or draws the fields below yet.
  /** Nothing moves anymore, for the reason in `stuckReason`, e.g. "merge conflict". */
  stuck?: boolean;
  stuckReason?: string | null;
  /** The name of someone else whose run touches the same file. */
  overlapWith?: string | null;
  /** Where the work is, e.g. "main" or "PR #208". */
  ref?: string;
}

export interface Project {
  repo: string;
  name: string;
  url: string;
  items: Item[];
  backlog: number;
  /** The last real work, however old. Null when there is none in what was fetched. */
  lastWorkAt: string | null;
}
