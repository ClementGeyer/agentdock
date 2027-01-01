import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { commit, issue, job, pull, repo, run, step } from "../domain/fixtures";
import { discover, fetchLive } from "./client";
import type { RawRun } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const JOBS = [job("failure", [step("Run Claude Code", "failure")])];
const failed = run(5, "Issue 1", { status: "completed", conclusion: "failure" });

/** Plays Rust, for a repo with one issue in progress. */
function answer(runs: RawRun[], jobs: () => Promise<unknown> = async () => JOBS) {
  const nodes = <T>(list: T[]) => ({ nodes: list });
  const { url } = repo();
  const live = { url, workflow: null, closedIssues: nodes([]), openPulls: nodes([]), closedPulls: nodes([]) };
  const r0 = { ...live, openIssues: nodes([issue(1, ["in-progress"])]) };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "github_query") return { rateLimit: null, r0 };
    return command === "github_runs" ? structuredClone(runs) : jobs();
  });
}
const jobRequests = () => vi.mocked(invoke).mock.calls.filter(([command]) => command === "github_run_jobs");

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

test("the login of the viewer comes with the repos", async () => {
  const labels = { ready: {}, progress: {}, blocked: {} };
  const nodes = [{ nameWithOwner: "o/app", isTemplate: false, ...labels }];
  vi.mocked(invoke).mockResolvedValue({ viewer: { login: "ClementGeyer", repositories: { nodes } } });
  expect(await discover()).toEqual({ login: "ClementGeyer", repos: [{ repo: "o/app", auto: true }] });
});

test("a healthy refresh asks for no jobs", async () => {
  answer([
    run(6, "Issue 1"),
    { ...failed, created_at: "2026-12-01T00:00:00Z" },
    run(7, "CI", { name: "CI" }),
  ]);
  const { data } = await fetchLive(["o/app"]);
  expect(data[0]?.runs).toHaveLength(3);
  expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual(["github_query", "github_runs"]);
});

test("a failed run gets its jobs, and the others stay as they are", async () => {
  const other = run(4, "Issue 9", { status: "completed", conclusion: "failure" });
  answer([failed, other]);
  const { data } = await fetchLive(["o/app"]);
  expect(jobRequests()).toEqual([["github_run_jobs", { repo: "o/app", runId: 5 }]]);
  expect(data[0]?.runs).toEqual([{ ...failed, jobs: JOBS }, other]);
});

test("the refresh goes on without the jobs when GitHub refuses them", async () => {
  answer([failed], () => Promise.reject({ kind: "github", message: "GitHub answered 404 Not Found" }));
  const { data } = await fetchLive(["o/app"]);
  expect(jobRequests()).toHaveLength(1);
  expect(data[0]?.runs).toEqual([{ ...failed, jobs: null }]);
});

describe("the commits of the branches", () => {
  const nodes = <T>(list: T[]) => ({ nodes: list });
  const { url } = repo();
  const merged = pull(2, [], { state: "MERGED", mergedAt: "2026-12-23T11:00:00Z", baseRefName: "debug" });
  const live = {
    url,
    workflow: null,
    openIssues: nodes([]),
    closedIssues: nodes([]),
    openPulls: nodes([]),
    closedPulls: nodes([merged]),
  };
  const rate = (cost: number, remaining: number) => ({ cost, remaining, resetAt: "2026-12-23T13:00:00Z" });
  const ref = (name: string, hasNextPage: boolean) => ({
    ref: { name, target: { history: { pageInfo: { hasNextPage }, ...nodes([commit(name, 1, null)]) } } },
  });
  /** Plays Rust, for a repo with pull requests merged into `debug`, and an empty one. */
  const play = (commits: () => Promise<unknown>) =>
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command !== "github_query") return [];
      if ((args as { query: string }).query.startsWith("query Commits")) return commits();
      const r0 = { ...live, defaultBranchRef: { name: "main" } };
      const r1 = { ...live, defaultBranchRef: null, closedPulls: nodes([]) };
      return { rateLimit: rate(8, 4000), r0, r1 };
    });

  test("are asked once for all the repos, and their cost counts for the next refresh", async () => {
    play(async () => ({ rateLimit: rate(1, 3999), b0: ref("main", true), b1: ref("debug", false) }));
    const answer = await fetchLive(["o/app", "o/empty"]);
    const queries = vi.mocked(invoke).mock.calls.filter(([command]) => command === "github_query");
    expect(queries.map(([, args]) => (args as { variables: object }).variables)[1]).toEqual({
      ...{ o0: "o", n0: "app", b0: "refs/heads/main" },
      ...{ o1: "o", n1: "app", b1: "refs/heads/debug" },
    });
    expect(queries).toHaveLength(2);
    expect(answer.data.map((d) => d.branches.map((b) => [b.name, b.commits.length, b.hasOlder]))).toEqual([
      [
        ["main", 1, true],
        ["debug", 1, false],
      ],
      [],
    ]);
    expect(answer.rate).toEqual(rate(9, 3999));
  });

  test("can be missing without hiding the rest, like a branch that was deleted", async () => {
    play(() => Promise.reject({ kind: "github", message: "GitHub answered 502 Bad Gateway" }));
    const failed = await fetchLive(["o/app"]);
    expect(failed.data[0]).toMatchObject({ closedPulls: [merged], branches: [] });
    expect(failed.rate).toEqual(rate(8, 4000));
    play(async () => ({ rateLimit: rate(1, 3999), b0: ref("main", false), b1: { ref: null } }));
    const deleted = await fetchLive(["o/app"]);
    expect(deleted.data[0]?.branches.map((b) => b.name)).toEqual(["main"]);
  });
});
