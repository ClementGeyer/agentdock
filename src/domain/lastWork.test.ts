import { describe, expect, test } from "vitest";
import type { RepoData } from "../github/types";
import { ago, branch, commit, issue, NOW, pull, repo, run } from "./fixtures";
import { buildProject } from "./stage";

const last = (more: Partial<RepoData>) => buildProject(repo(more), NOW).lastWorkAt;
const HOUR = 60;
const DAY = 24 * HOUR;
/** Finished a minute ago, the latest thing in every test that has one. */
const finished = { status: "completed", conclusion: "success", updated_at: ago(1) };
const MAINTENANCE = [
  run(1, "Next issue", { ...finished, name: "Next issue", event: "schedule" }),
  run(2, "Issue 1", { ...finished, name: "Next issue", event: "issues" }),
  run(3, "PR 2", { ...finished, name: "Auto-merge Claude PRs into debug", event: "workflow_run" }),
  run(4, "Delete merged branches", { ...finished, name: "Delete merged branches", event: "workflow_run" }),
  run(5, "PR 2", { ...finished, name: "CI", event: "pull_request" }),
  run(6, "PR 2", { ...finished, name: "Rust", event: "pull_request" }),
  // A comment that did not call Claude, and Claude on a schedule.
  run(7, "Issue 1", { ...finished, conclusion: "skipped" }),
  run(8, "Issue 1", { ...finished, event: "schedule" }),
];

test("without anything fetched, there is no last work", () => {
  expect(last({})).toBeNull();
});

describe("maintenance", () => {
  test("alone is not work", () => {
    for (const r of MAINTENANCE) expect(last({ runs: [r] }), `${r.name}, ${r.event}`).toBeNull();
    expect(last({ runs: MAINTENANCE })).toBeNull();
  });

  test("does not move the time of older work", () => {
    const work = run(9, "Issue 1", { ...finished, updated_at: ago(2 * DAY) });
    expect(last({ runs: [...MAINTENANCE, work] })).toBe(ago(2 * DAY));
  });

  test("a label that changes on an issue is not work, open or closed", () => {
    const labelled = { createdAt: ago(3 * DAY), updatedAt: ago(1) };
    expect(last({ openIssues: [issue(1, ["ready"], labelled)] })).toBe(ago(3 * DAY));
    const closed = issue(1, [], { ...labelled, closedAt: ago(2 * DAY) });
    expect(last({ closedIssues: [closed] })).toBe(ago(2 * DAY));
  });
});

describe("noise", () => {
  const dependabot = { __typename: "Bot", login: "dependabot" };
  const work = issue(1, [], { createdAt: ago(3 * DAY) });
  const bump = { author: dependabot, headRefName: "dependabot/npm/vite-8", createdAt: ago(5) };

  test("the pull requests, issues and runs of a bot are not work", () => {
    expect(last({ openPulls: [pull(2, [], bump)], openIssues: [work] })).toBe(ago(3 * DAY));
    const merged = pull(2, [], { ...bump, state: "MERGED", mergedAt: ago(2) });
    expect(last({ closedPulls: [merged], openIssues: [work] })).toBe(ago(3 * DAY));
    const dashboard = issue(4, [], { author: { login: "renovate" }, createdAt: ago(5) });
    expect(last({ openIssues: [dashboard, work] })).toBe(ago(3 * DAY));
    const review = { ...finished, name: "Claude Code Review" };
    const byBot = run(5, "PR 2", { ...review, triggering_actor: { login: "dependabot[bot]", type: "Bot" } });
    expect(last({ runs: [byBot], openIssues: [work] })).toBe(ago(3 * DAY));
    // Someone else started it again, on the branch of the bot.
    const rerun = run(5, "PR 2", { ...review, head_branch: bump.headRefName });
    expect(last({ runs: [rerun], openPulls: [pull(2, [], bump)], openIssues: [work] })).toBe(ago(3 * DAY));
  });

  test("the merge queue is not work", () => {
    const queue = { ...finished, head_branch: "gh-readonly-queue/main/pr-12-3f2a" };
    expect(last({ runs: [run(5, "PR 2", queue)] })).toBeNull();
  });
});

describe("work", () => {
  test("a run of Claude counts from its start, then from its end", () => {
    const times = { created_at: ago(30), run_started_at: ago(20), updated_at: ago(5) };
    for (const name of ["Claude Code", "Claude Code Review"]) {
      expect(last({ runs: [run(1, "Issue 1", { ...times, name })] })).toBe(ago(20));
      expect(last({ runs: [run(1, "Issue 1", { ...times, name, run_started_at: null })] })).toBe(ago(30));
      for (const conclusion of ["success", "failure", "cancelled"]) {
        const ended = run(1, "Issue 1", { ...times, name, status: "completed", conclusion });
        expect(last({ runs: [ended] })).toBe(ago(5));
      }
    }
  });

  test("an issue counts when it is created, then when it is closed", () => {
    expect(last({ openIssues: [issue(1, [], { createdAt: ago(40) })] })).toBe(ago(40));
    expect(last({ closedIssues: [issue(1, [], { closedAt: ago(15) })] })).toBe(ago(15));
  });

  test("a pull request counts when it is created, updated while open, and merged", () => {
    const times = { createdAt: ago(3 * HOUR), updatedAt: ago(10) };
    expect(last({ openPulls: [pull(2, [], times)] })).toBe(ago(10));
    const merged = pull(2, [], { ...times, state: "MERGED", mergedAt: ago(HOUR) });
    expect(last({ closedPulls: [merged] })).toBe(ago(HOUR));
    // Closed without a merge: only its creation was work.
    expect(last({ closedPulls: [pull(2, [], { ...times, state: "CLOSED" })] })).toBe(ago(3 * HOUR));
  });

  test("a commit counts when no pull request brought it, by hand or by an AI, however old", () => {
    const sarah = { login: "sarahc" };
    const at = (...commits: Parameters<typeof branch>[1]) => last({ branches: [branch("main", commits)] });
    expect(at(commit("b", 3 * DAY, sarah), commit("a", 4 * DAY, sarah))).toBe(ago(3 * DAY));
    expect(at(commit("a", 5, sarah, "x\n\nCo-Authored-By: Claude <a@b>"))).toBe(ago(5));
    const squash = { state: "MERGED" as const, headRefName: "feature", isCrossRepository: false };
    const merged = commit("b", 1, sarah, "x (#2)", { associatedPullRequests: { nodes: [squash] } });
    expect(at(merged, commit("a", 2 * DAY, sarah))).toBe(ago(2 * DAY));
    expect(at(commit("b", 1, { login: "dependabot[bot]" }), commit("a", DAY, sarah))).toBe(ago(DAY));
  });

  test("the latest one wins, wherever it is", () => {
    const old = { createdAt: ago(5 * DAY), updatedAt: ago(5 * DAY) };
    const data = {
      openIssues: [issue(1, [], old)],
      closedIssues: [issue(3, [], { ...old, closedAt: ago(4 * DAY) })],
      closedPulls: [pull(4, [], { ...old, state: "MERGED", mergedAt: ago(3 * DAY) })],
      runs: [run(5, "Issue 1", { ...finished, updated_at: ago(2 * DAY) })],
    };
    expect(last(data)).toBe(ago(2 * DAY));
    expect(last({ ...data, openPulls: [pull(6, [], { ...old, updatedAt: ago(DAY) })] })).toBe(ago(DAY));
  });

  test("older than a day, it is still known when its line is gone", () => {
    const closed = issue(1, [], { createdAt: ago(5 * DAY), closedAt: ago(2 * DAY) });
    expect(buildProject(repo({ closedIssues: [closed] }), NOW)).toMatchObject({
      items: [],
      lastWorkAt: ago(2 * DAY),
    });
  });
});
