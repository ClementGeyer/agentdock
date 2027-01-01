import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, test, vi } from "vitest";
import { issue, job, repo, run, step } from "../domain/fixtures";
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
