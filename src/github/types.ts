/** Shapes returned by GitHub, limited to what the queries ask for. */

/** An account. `claude` is one of type "User", so only the table of `agents.config.ts` tells an AI from a person. */
export interface RawActor {
  login: string;
  /** The name on the profile. The REST API never gives it. */
  name?: string | null;
  /** "User", "Bot"... from GraphQL. */
  __typename?: string;
  /** The same, from the REST API. */
  type?: string;
}

export interface RawCommit {
  message: string;
  /** `user` is null when GitHub knows no account for the email. The committer is not asked: see `attribution.ts`. */
  author?: { user: RawActor | null } | null;
}

export interface RawComment {
  author: RawActor | null;
  body: string;
  createdAt: string;
  /** Moves each time Claude ticks a step of its checklist. */
  updatedAt?: string;
}

export interface RawIssue {
  number: number;
  title: string;
  url: string;
  author?: RawActor | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  labels: { nodes: { name: string }[] };
  comments?: { nodes: RawComment[] };
}

export type RawCheck =
  | {
      __typename: "CheckRun";
      name: string;
      status: string;
      conclusion: string | null;
      detailsUrl: string | null;
    }
  | { __typename: "StatusContext"; context: string; state: string; targetUrl: string | null };

export interface RawPull {
  number: number;
  title: string;
  url: string;
  author: RawActor | null;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  headRefName: string;
  baseRefName: string;
  body: string;
  mergeable?: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  /** Its own last commits, for who made them and the AI that signed them. */
  signatures?: { nodes: { commit: RawCommit }[] };
  closingIssuesReferences: { nodes: { number: number }[] };
  reviewThreads?: { nodes: { isResolved: boolean; isOutdated: boolean }[] };
  commits?: { nodes: { commit: { statusCheckRollup: { contexts: { nodes: RawCheck[] } } | null } }[] };
}

export interface RawStep {
  name: string;
  /** Stays "in_progress" when the runner went away, even though the job is completed. */
  status: string;
  conclusion: string | null;
}

/** A job of a workflow run, from the REST API. */
export interface RawJob {
  conclusion: string | null;
  run_attempt: number;
  steps?: RawStep[];
}

/** A workflow run, from the REST API. */
export interface RawRun {
  id: number;
  /** 1, then one more for each rerun, which keeps the `id`. */
  run_attempt: number;
  name: string;
  display_title: string;
  head_branch: string | null;
  /** What started it, e.g. "issue_comment" or "schedule". */
  event: string;
  /** Who started it, or its last rerun. */
  triggering_actor?: RawActor | null;
  status: string;
  conclusion: string | null;
  created_at: string;
  run_started_at: string | null;
  updated_at: string;
  html_url: string;
  /** Added by `fetchLive` to the runs of `failedRuns`, and to no other. Null when GitHub did not answer. */
  jobs?: RawJob[] | null;
}

export interface RepoData {
  repo: string;
  url: string;
  /** The last push to any branch, by anyone. */
  pushedAt: string | null;
  openIssues: RawIssue[];
  closedIssues: RawIssue[];
  openPulls: RawPull[];
  closedPulls: RawPull[];
  runs: RawRun[];
  /** The repo's claude.yml, which says the model it starts. */
  workflow: string | null;
}
