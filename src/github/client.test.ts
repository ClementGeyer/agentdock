import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { check, commit, issue, job, NOW, pull, repo, run, step } from "../domain/fixtures";
import { buildProject } from "../domain/stage";
import { discover, fetchLive } from "./client";
import type { RawRun } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const RESET = "2026-12-23T13:00:00Z";
const rate = (cost: number, remaining: number) => ({ cost, remaining, resetAt: RESET });
const nodes = <T>(list: T[]) => ({ nodes: list });
const JOBS = [job("failure", [step("Run Claude Code", "failure")])];
const failed = run(5, "Issue 1", { status: "completed", conclusion: "failure" });

/** Plays Rust, for a repo with one issue in progress. */
function answer(runs: RawRun[], jobs: () => Promise<unknown> = async () => JOBS) {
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
    expect(answer.budget).toEqual({ remaining: 3999, resetAt: RESET, perRepo: 4.5 });
    expect([answer.failed, answer.error]).toEqual([[], null]);
  });

  test("can be missing without hiding the rest, like a branch that was deleted", async () => {
    play(() => Promise.reject({ kind: "github", message: "GitHub answered 502 Bad Gateway" }));
    const failed = await fetchLive(["o/app"]);
    expect(failed.data[0]).toMatchObject({ closedPulls: [merged], branches: [] });
    expect(failed).toMatchObject({ failed: [], error: null, budget: { remaining: 4000, perRepo: 8 } });
    play(async () => ({ rateLimit: rate(1, 3999), b0: ref("main", false), b1: { ref: null } }));
    const deleted = await fetchLive(["o/app"]);
    expect(deleted.data[0]?.branches.map((b) => b.name)).toEqual(["main"]);
  });
});

describe("the files of the commits of a session", () => {
  const signed = (oid: string) => commit(oid, 5, { login: "ann" }, "Work\n\nCo-Authored-By: Claude <a@b>");
  const openPull = pull(1, [], { author: { login: "sarahc" }, files: nodes([{ path: "a.ts" }]) });
  const empty = { workflow: null, openIssues: nodes([]), closedIssues: nodes([]), closedPulls: nodes([]) };
  /** Plays Rust, for a repo with a session of two commits. */
  const play = (openPulls: object[], files: (oid: string) => Promise<string[]>) =>
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "github_commit_files") return files((args as { oid: string }).oid);
      if (command !== "github_query") return [];
      const history = { pageInfo: { hasNextPage: false }, ...nodes([signed("b"), signed("a")]) };
      if ((args as { query: string }).query.startsWith("query Commits"))
        return { rateLimit: null, b0: { ref: { name: "main", target: { history } } } };
      const r0 = { ...empty, url: "", defaultBranchRef: { name: "main" }, openPulls: nodes(openPulls) };
      return { rateLimit: null, r0 };
    });
  const asked = () => vi.mocked(invoke).mock.calls.filter(([command]) => command === "github_commit_files");

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test("are asked when someone else works there, and one that fails only leaves its own out", async () => {
    play([openPull], async (oid) => {
      if (oid === "b") throw { kind: "github", message: "GitHub answered 404" };
      return ["a.ts"];
    });
    const { data, error } = await fetchLive(["o/app"]);
    expect(asked().map(([, args]) => args)).toEqual([
      { repo: "o/app", oid: "b" },
      { repo: "o/app", oid: "a" },
    ]);
    expect(error).toBeNull();
    expect(data[0]?.branches[0]?.commits.map((c) => c.files)).toEqual([null, ["a.ts"]]);
    const items = data.flatMap((d) => buildProject(d, NOW).items);
    expect(items.map((i) => i.overlapWith)).toEqual(["sarahc", "ann"]);
  });

  test("are not asked for someone who works alone", async () => {
    play([], async () => []);
    await fetchLive(["o/app"]);
    expect(asked()).toEqual([]);
  });
});

describe("many repos", () => {
  const empty = {
    url: "https://github.com/o/x",
    workflow: null,
    defaultBranchRef: null,
    ...{ openIssues: nodes([]), closedIssues: nodes([]), openPulls: nodes([]), closedPulls: nodes([]) },
  };
  const tooHeavy = { kind: "github", message: "Resource limits for this query exceeded" };
  /** Plays Rust, and gives the repos of each live request to `reply`. */
  const play = (reply: (repos: string[]) => object) =>
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command !== "github_query") return [];
      const { o0, n0, o1, n1 } = (args as { variables: Record<string, string> }).variables;
      return reply([`${o0}/${n0}`, ...(o1 ? [`${o1}/${n1}`] : [])]);
    });

  test("are read in several requests, whose points add up", async () => {
    let remaining = 4000;
    play((repos) => {
      remaining -= 4;
      return { rateLimit: rate(2 * repos.length, remaining), r0: empty, r1: repos[1] ? empty : undefined };
    });
    const repos = ["o/a", "o/b", "o/c", "o/d", "o/e"];
    const live = await fetchLive(repos);
    expect(live.data.map((d) => d.repo)).toEqual(repos);
    expect(live).toMatchObject({ failed: [], error: null });
    expect(live.budget).toEqual({ remaining: 3988, resetAt: RESET, perRepo: 2 });
  });

  test("do not all fail with the request of one of them", async () => {
    play((repos) => {
      if (repos.includes("o/c")) throw tooHeavy;
      return { rateLimit: rate(4, 4000), r0: empty, r1: empty };
    });
    const live = await fetchLive(["o/a", "o/b", "o/c", "o/d"]);
    expect(live.data.map((d) => d.repo)).toEqual(["o/a", "o/b"]);
    expect(live).toMatchObject({ failed: ["o/c", "o/d"], error: tooHeavy, budget: { perRepo: 2 } });
  });

  test("that all fail say why, and nothing about the limit", async () => {
    play(() => {
      throw tooHeavy;
    });
    expect(await fetchLive(["o/a"])).toEqual({ data: [], failed: ["o/a"], error: tooHeavy, budget: null });
    expect(await fetchLive([])).toEqual({ data: [], failed: [], error: null, budget: null });
  });

  test("one that the account cannot see is left out, and has not failed", async () => {
    play(() => ({ rateLimit: rate(1, 4000), r0: null, r1: empty }));
    const live = await fetchLive(["o/gone", "o/b"]);
    expect(live.data.map((d) => d.repo)).toEqual(["o/b"]);
    expect(live.failed).toEqual([]);
  });

  test("a private one shows its pull requests when the token may not read the checks", async () => {
    // GitHub answers null for each check, to a fine-grained token.
    const hidden = (...checks: unknown[]) => ({
      commits: nodes([{ commit: { statusCheckRollup: { contexts: nodes(checks) } } }]),
    });
    const openPulls = nodes([
      { ...pull(1), ...hidden(null, null) },
      { ...pull(2), ...hidden(null, check("ci", "FAILURE")) },
      { ...pull(3), commits: nodes([null]), signatures: nodes([null]), closingIssuesReferences: null },
      null,
    ]);
    play(() => ({ rateLimit: rate(2, 4000), r0: { ...empty, openPulls } }));
    const { data } = await fetchLive(["o/private"]);
    const items = data.flatMap((d) => buildProject(d, NOW).items);
    expect(Object.fromEntries(items.map((i) => [i.number, i.status]))).toEqual({
      1: "In review",
      2: "Checks failed",
      3: "In review",
    });
  });
});
