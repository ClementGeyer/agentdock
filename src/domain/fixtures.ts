import type {
  RawActor,
  RawBranch,
  RawBranchCommit,
  RawCheck,
  RawIssue,
  RawJob,
  RawPull,
  RawRun,
  RawStep,
  RepoData,
} from "../github/types";

/** Builders shared by the tests. */
export const NOW = Date.parse("2026-12-23T12:00:00Z");
export const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

export const issue = (number: number, labels: string[] = [], more: Partial<RawIssue> = {}): RawIssue => ({
  number,
  title: `Issue ${number}`,
  url: `https://github.com/o/app/issues/${number}`,
  createdAt: ago(300),
  updatedAt: ago(30),
  closedAt: null,
  labels: { nodes: labels.map((name) => ({ name })) },
  comments: { nodes: [] },
  ...more,
});

export const check = (name: string, conclusion: string | null): RawCheck => ({
  __typename: "CheckRun",
  name,
  status: conclusion ? "COMPLETED" : "IN_PROGRESS",
  conclusion,
  detailsUrl: null,
});

export const pull = (number: number, checks: RawCheck[] = [], more: Partial<RawPull> = {}): RawPull => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/app/pull/${number}`,
  author: null,
  state: "OPEN",
  isDraft: false,
  createdAt: ago(20),
  updatedAt: ago(10),
  mergedAt: null,
  headRefName: "feature",
  headRepository: { nameWithOwner: "o/app" },
  baseRefName: "debug",
  body: "",
  mergeable: "MERGEABLE",
  closingIssuesReferences: { nodes: [] },
  reviewThreads: { nodes: [] },
  commits: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: checks } } } }] },
  ...more,
});

export const run = (id: number, title: string, more: Partial<RawRun> = {}): RawRun => ({
  id,
  run_attempt: 1,
  name: "Claude Code",
  display_title: title,
  head_branch: "debug",
  head_repository: { full_name: "o/app" },
  event: "issue_comment",
  status: "in_progress",
  conclusion: null,
  created_at: ago(6),
  run_started_at: ago(6),
  updated_at: ago(1),
  html_url: `https://github.com/o/app/actions/runs/${id}`,
  ...more,
});

export const step = (name: string, conclusion: string | null, status = "completed"): RawStep => ({
  name,
  status,
  conclusion,
});

export const job = (conclusion: string, steps: RawStep[], more: Partial<RawJob> = {}): RawJob => ({
  conclusion,
  run_attempt: 1,
  steps,
  ...more,
});

/** A run that has waited for a runner for some minutes. */
export const queuedRun = (id: number, title: string, minutes: number, more: Partial<RawRun> = {}): RawRun =>
  run(id, title, { status: "queued", created_at: ago(minutes), run_started_at: ago(minutes), ...more });

/** A commit on a branch, by someone GitHub knows, or by nobody it knows when `user` is null. */
export const commit = (
  oid: string,
  minutes: number,
  user: RawActor | null,
  message = `Commit ${oid}`,
  more: Partial<RawBranchCommit> = {},
): RawBranchCommit => ({
  oid,
  url: `https://github.com/o/app/commit/${oid}`,
  message,
  committedDate: ago(minutes),
  author: { user },
  associatedPullRequests: { nodes: [] },
  ...more,
});

/** Its commits are given newest first, like GitHub does. */
export const branch = (name: string, commits: RawBranchCommit[], hasOlder = false): RawBranch => ({
  name,
  commits,
  hasOlder,
});

export const repo = (more: Partial<RepoData> = {}): RepoData => ({
  repo: "o/app",
  url: "https://github.com/o/app",
  pushedAt: null,
  openIssues: [],
  closedIssues: [],
  openPulls: [],
  closedPulls: [],
  defaultBranch: "main",
  branches: [],
  runs: [],
  workflow: null,
  ...more,
});
