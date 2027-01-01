export type Stage = "coding" | "review" | "queued" | "merged" | "backlog";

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
  /** Nothing moves anymore, for the reason in `stuckReason`. The task keeps its stage, and its mark is dimmed. */
  stuck: boolean;
  /** In the words of its line, e.g. "merge conflict". Null unless `stuck`. */
  stuckReason: string | null;
  /** Stuck by the time alone: nothing happened, so there is nothing to notify. */
  stale: boolean;
  /** Short state in words, e.g. "Checks running". */
  status: string;
  /** Why it is in this state, when that helps. */
  detail: string | null;
  since: string;
  /** The AI on the task. Null for a person, or when unknown. */
  agent: Agent | null;
  progress: Progress | null;
  pull: { number: number; url: string } | null;
  /** Where the work is: the pull request once it exists, the issue before. E.g. "PR #208" or "#199". */
  ref: string;
  /** The run behind the state: Claude's while it codes or when it failed, the queued one when it waits for a runner. */
  runUrl: string | null;
  /** Who did it, or launched the AI on it. Null when GitHub names nobody. */
  person?: Person | null;
  /** The name of someone else whose run touches the same file. Nothing sets or draws it yet. */
  overlapWith?: string | null;
}

export interface Project {
  repo: string;
  name: string;
  url: string;
  items: Item[];
  backlog: number;
  /** The last real work, however old. Null when there is none in what was fetched. */
  lastWorkAt: string | null;
  /** The last push to any branch. Null for an empty repo. */
  pushedAt: string | null;
}
