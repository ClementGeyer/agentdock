import { invoke } from "@tauri-apps/api/core";
import { workBranches } from "../domain/sessions";
import { failedRuns, sharedCommits } from "../domain/stage";
import { commitsQuery, DISCOVER, liveQuery, requestsFor } from "./queries";
import type { Budget, RateLimit } from "./schedule";
import type { RawBranchCommit, RawIssue, RawJob, RawPull, RawRun, RepoData } from "./types";

export type ErrorKind = "ghMissing" | "signedOut" | "offline" | "rateLimited" | "github";

export interface GitHubError {
  kind: ErrorKind;
  message: string;
}

export const asGitHubError = (e: unknown): GitHubError =>
  typeof e === "object" && e !== null && "kind" in e
    ? (e as GitHubError)
    : { kind: "github", message: e instanceof Error ? e.message : String(e) };

/**
 * GitHub puts a null in a list for each thing that the token may not read, like the checks of a private repo with a
 * fine-grained token. The rest of the answer is still good.
 */
export function withoutNulls<T>(value: T): T {
  if (Array.isArray(value)) return value.filter((v) => v !== null).map(withoutNulls) as T;
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, withoutNulls(v)])) as T;
}

const query = async <T>(request: { query: string; variables: object }) =>
  withoutNulls(await invoke<T>("github_query", request));

export interface RepoChoice {
  repo: string;
  /** Has the three workflow labels, so it is followed unless switched off. */
  auto: boolean;
}

interface DiscoverAnswer {
  viewer: {
    login: string;
    repositories: {
      nodes: {
        nameWithOwner: string;
        isTemplate: boolean;
        ready: object | null;
        progress: object | null;
        blocked: object | null;
      }[];
    };
  };
}

export async function discover(): Promise<{ login: string; repos: RepoChoice[] }> {
  const { viewer } = await query<DiscoverAnswer>({ query: DISCOVER, variables: {} });
  const repos = viewer.repositories.nodes.map((r) => ({
    repo: r.nameWithOwner,
    auto: Boolean(r.ready && r.progress && r.blocked) && !r.isTemplate,
  }));
  return { login: viewer.login, repos };
}

interface LiveRepo {
  nameWithOwner: string;
  url: string;
  pushedAt: string | null;
  /** Null in an empty repo. */
  defaultBranchRef: { name: string } | null;
  workflow: { text?: string | null } | null;
  openIssues: { nodes: RawIssue[] };
  closedIssues: { nodes: RawIssue[] };
  openPulls: { nodes: RawPull[] };
  closedPulls: { nodes: RawPull[] };
}

/** Gives the failed runs their jobs, to say why they failed. Without an answer, the line only says less. */
async function addJobs(data: RepoData) {
  const ask = async (run: RawRun) => {
    const about = { repo: data.repo, runId: run.id };
    run.jobs = await invoke<RawJob[] | null>("github_run_jobs", about).catch(() => null);
  };
  await Promise.all(failedRuns(data).map(ask));
}

interface CommitsRepo {
  /** Null once the branch is deleted. */
  ref: {
    name: string;
    target: { history?: { pageInfo: { hasNextPage: boolean }; nodes: RawBranchCommit[] } } | null;
  } | null;
}

/** Gives each repo the last commits of its branches. Without an answer, its other lines are still worth showing. */
async function addCommits(data: RepoData[]): Promise<RateLimit | null> {
  const asked = data.flatMap((d) => workBranches(d).map((branch) => ({ data: d, repo: d.repo, branch })));
  if (asked.length === 0) return null;
  const answer = await query<{ rateLimit: RateLimit } & Record<string, CommitsRepo | null>>(
    commitsQuery(asked),
  ).catch(() => null);
  asked.forEach(({ data: { branches } }, i) => {
    const ref = answer?.[`b${i}`]?.ref;
    const history = ref?.target?.history;
    if (history) {
      branches.push({ name: ref.name, commits: history.nodes, hasOlder: history.pageInfo.hasNextPage });
    }
  });
  return answer?.rateLimit ?? null;
}

/** Gives the commits of a session their files, when someone else can touch the same ones. Rust asks for each only once. */
async function addFiles({ repo, branches }: RepoData, shared: string[]) {
  const ask = async (oid: string) => {
    const files = await invoke<string[]>("github_commit_files", { repo, oid }).catch(() => null);
    // A commit can be on both branches.
    for (const commit of branches.flatMap((b) => b.commits)) if (commit.oid === oid) commit.files = files;
  };
  await Promise.all(shared.map(ask));
}

/** Everything about the repos of one request, and the limit after each answer. */
async function readRepos(repos: string[]): Promise<{ data: RepoData[]; rates: RateLimit[] }> {
  const [answer, runs] = await Promise.all([
    query<{ rateLimit: RateLimit | null } & Record<string, LiveRepo | null>>(liveQuery(repos)),
    // Actions can be disabled on a repo: its issues and pull requests are still worth showing.
    Promise.all(repos.map((repo) => invoke<RawRun[] | null>("github_runs", { repo }).catch(() => null))),
  ]);
  const data = repos.flatMap((repo, i): RepoData[] => {
    const live = answer[`r${i}`];
    if (!live) return [];
    return [
      {
        repo,
        url: live.url,
        pushedAt: live.pushedAt,
        openIssues: live.openIssues.nodes,
        closedIssues: live.closedIssues.nodes,
        openPulls: live.openPulls.nodes,
        closedPulls: live.closedPulls.nodes,
        defaultBranch: live.defaultBranchRef?.name ?? null,
        branches: [],
        runs: runs[i] ?? [],
        workflow: live.workflow?.text ?? null,
      },
    ];
  });
  const [commitsRate] = await Promise.all([addCommits(data), ...data.map(addJobs)]);
  const now = Date.now();
  await Promise.all(data.map((d) => addFiles(d, sharedCommits(d, now))));
  return { data, rates: [answer.rateLimit, commitsRate].filter((r) => r !== null) };
}

export interface Live {
  /** Without the repos that GitHub does not show to this account. */
  data: RepoData[];
  /** The repos of the requests that failed: nothing new is known about them. */
  failed: string[];
  /** Why the first of these requests failed. Null when all of them worked. */
  error: GitHubError | null;
  /** Null when GitHub did not tell. */
  budget: Budget | null;
}

/** Reads some repos, in as many requests as it takes. One that fails takes nothing away from the others. */
export async function fetchLive(repos: string[]): Promise<Live> {
  const requests = requestsFor(repos);
  const answers = await Promise.all(
    requests.map((asked) => readRepos(asked).catch((e) => ({ asked, error: asGitHubError(e) }))),
  );
  const read = answers.filter((a) => "data" in a);
  const refused = answers.filter((a) => "error" in a);
  const rates = read.flatMap((a) => a.rates);
  const [last] = [...rates].sort((a, b) => a.remaining - b.remaining);
  const cost = rates.reduce((sum, r) => sum + r.cost, 0);
  const failed = refused.flatMap((a) => a.asked);
  return {
    data: read.flatMap((a) => a.data),
    failed,
    error: refused[0]?.error ?? null,
    budget: last
      ? { remaining: last.remaining, resetAt: last.resetAt, perRepo: cost / (repos.length - failed.length) }
      : null,
  };
}
