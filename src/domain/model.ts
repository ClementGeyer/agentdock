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
  /** Reported by GitHub or the local session. */
  model: string | null;
  /** Reasoning effort when reported. */
  effort: string | null;
}

export interface Person {
  /** Their account on GitHub, which tells apart two people with the same name. */
  login: string;
  /** What the dock calls them: "You", "Sarah", or the login when there is no name. */
  name: string;
}

/** Commits pushed straight to a branch, without a pull request. */
export interface Pushed {
  count: number;
  /** There can be older ones, out of what was read: `count` is then the least there is. */
  more: boolean;
}

/** What a person pushed by hand, for the last line of a project. */
export interface HandCommits extends Pushed {
  /** Null when GitHub knows no account for the author. */
  person: Person | null;
  branch: string;
  /** The latest one. */
  since: string;
}

/** How a live agent is doing. One that ended has no line. */
export type LiveState = "working" | "idle" | "stale";

/**
 * One line of the dock: an issue followed to its merge, a pull request without an issue, or the commits that an AI pushes
 * straight to a branch.
 */
export interface Item {
  key: string;
  repo: string;
  /** Of the issue, or else of the pull request. Null for commits without either. */
  number: number | null;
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
  /** Where the work is: the pull request once it exists, the issue before, or a branch. E.g. "PR #208", "#199", "main". */
  ref: string;
  /** The run behind the state: Claude's while it codes or when it failed, the queued one when it waits for a runner. */
  runUrl: string | null;
  /** Who did it, or launched the AI on it. Null when GitHub names nobody. */
  person?: Person | null;
  /** Only on a direct-commit session: what was pushed so far. Its `since` is the latest commit. */
  pushed?: Pushed;
  /** The paths it touches, for a pull request or a session. Absent when they are not known. */
  files?: ReadonlySet<string>;
  /** Someone else whose work under way touches one of the same files, as inside a sentence: "Sarah", "you". */
  overlapWith?: string | null;
  /** The branch that the line is about. Absent when other work can be on it too, or when there is none. */
  branch?: string;
  /** The sessions that its commits name, as they are written there. */
  sessions?: string[];
  /** Only on an agent seen at work before GitHub shows it. `pushed` when its branch is there all the same. */
  pullTitle?: string;
  desktop?: {
    state: LiveState;
    title: string;
    model: string;
    branch: string | null;
    changes?: Changes;
    target: string;
  };
  live?: { state: LiveState; pushed: boolean };
}

export interface Changes {
  target: string;
  additions: number;
  deletions: number;
  files: number;
  ahead: number;
  behind: number;
}

export interface Project {
  targets?: string[];
  repo: string;
  name: string;
  url: string;
  items: Item[];
  backlog: number;
  /** The latest work by hand, for an hour. It neither counts as a task nor keeps the project awake. */
  handCommits: HandCommits | null;
  /** The last real work, however old. Null when there is none in what was fetched. */
  lastWorkAt: string | null;
  /** The last push to any branch. Null for an empty repo. */
  pushedAt: string | null;
}
