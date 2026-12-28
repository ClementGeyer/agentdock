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
