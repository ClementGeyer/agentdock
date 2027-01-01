import { invoke } from "@tauri-apps/api/core";
import { failedRuns } from "../domain/stage";
import { DISCOVER, liveQuery } from "./queries";
import type { RateLimit } from "./schedule";
import type { RawIssue, RawJob, RawPull, RawRun, RepoData } from "./types";

export type ErrorKind = "ghMissing" | "signedOut" | "offline" | "rateLimited" | "github";

export interface GitHubError {
  kind: ErrorKind;
  message: string;
}

export const asGitHubError = (e: unknown): GitHubError =>
  typeof e === "object" && e !== null && "kind" in e
    ? (e as GitHubError)
    : { kind: "github", message: e instanceof Error ? e.message : String(e) };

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
  const { viewer } = await invoke<DiscoverAnswer>("github_query", { query: DISCOVER, variables: {} });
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

export async function fetchLive(repos: string[]): Promise<{ data: RepoData[]; rate: RateLimit | null }> {
  if (repos.length === 0) return { data: [], rate: null };
  const [answer, runs] = await Promise.all([
    invoke<{ rateLimit: RateLimit } & Record<string, LiveRepo | null>>("github_query", liveQuery(repos)),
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
        runs: runs[i] ?? [],
        workflow: live.workflow?.text ?? null,
      },
    ];
  });
  await Promise.all(data.map(addJobs));
  return { data, rate: answer.rateLimit };
}
