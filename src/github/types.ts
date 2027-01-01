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
  author?: { user: RawActor | null; email?: string | null } | null;
}

/** A commit read on a branch, and not on a pull request. */
export interface RawBranchCommit extends RawCommit {
  oid: string;
  url: string;
  /** GitHub does not tell when it was pushed. A rebase moves this date, and not the one of its author. */
  committedDate: string;
  /** Merged ones on any branch, or open ones that have it. */
  associatedPullRequests: {
    nodes: { state: RawPull["state"]; headRefName: string; isCrossRepository: boolean }[];
  } | null;
  /** The paths it changed. Added by `fetchLive` to those of `sharedCommits`. Null when GitHub did not answer. */
  files?: string[] | null;
}

export interface RawBranch {
  name: string;
  /** The last ones, newest first. */
  commits: RawBranchCommit[];
  /** There are older ones, which were not asked. */
  hasOlder: boolean;
}

export interface RawComment {
  author: RawActor | null;
  body: string;
  createdAt: string;
  /** Moves each time Claude ticks a step of its checklist. */
  updatedAt?: string;
}

/** A label that was added to an issue. */
export interface RawLabelEvent {
  actor: RawActor | null;
  createdAt: string;
  label: { name: string };
}

export interface RawIssue {
  number: number;
  title: string;
  url: string;
  author?: RawActor | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  /** Only asked for open issues, like the comments. */
  labels?: { nodes: { name: string }[] } | null;
  labelEvents?: { nodes: RawLabelEvent[] };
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
  /** Where its branch is: this repo or a fork. Null once the fork is deleted. */
  headRepository: { nameWithOwner: string } | null;
  baseRefName: string;
  body: string;
  mergeable?: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  /** Only while it waits in the merge queue. */
  mergeQueueEntry?: { enqueuer: RawActor | null; enqueuedAt: string } | null;
  assignees?: { nodes: RawActor[] };
  /** Those that still wait for an answer. A team has no login. */
  reviewRequests?: { nodes: { requestedReviewer: Partial<RawActor> | null }[] } | null;
  /** Its own last commits, for who made them and the AI that signed them. */
  signatures?: { nodes: { commit: RawCommit }[] };
  /** The first files it changes. Only asked while it is open. */
  files?: { nodes: { path: string }[] } | null;
  /** They can be in another repo. */
  closingIssuesReferences: { nodes: { number: number; repository: { nameWithOwner: string } }[] } | null;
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
  /** Where that branch is, like the `headRepository` of a pull request. */
  head_repository: { full_name: string } | null;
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
  defaultBranch: string | null;
  /** Those of `workBranches` that GitHub answered, the default one first. */
  branches: RawBranch[];
  runs: RawRun[];
  /** The repo's claude.yml, which says the model it starts. */
  workflow: string | null;
}
