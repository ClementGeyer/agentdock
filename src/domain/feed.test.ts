import { expect, test } from "vitest";
import type { RepoData } from "../github/types";
import { buildFeed, newsworthy } from "./feed";
import { ago, issue, NOW, pull, repo, run } from "./fixtures";
import { buildProject } from "./stage";

const build = (more: Partial<RepoData>) => [buildProject(repo(more), NOW)];
const branch = { headRefName: "claude/issue-1-x" };

test("the feed tells the story of an issue, latest first", () => {
  const feed = buildFeed([
    repo({
      closedIssues: [issue(1, [], { createdAt: ago(90), closedAt: ago(9) })],
      closedPulls: [pull(2, [], { ...branch, state: "MERGED", createdAt: ago(40), mergedAt: ago(10) })],
      runs: [run(5, "Issue 1", { status: "completed", conclusion: "success", run_started_at: ago(60) })],
    }),
  ]);
  expect(feed.map((e) => e.text)).toEqual([
    "PR #2 merged into debug",
    "PR #2 opened",
    "Claude started",
    "Issue #1 created",
  ]);
});

test("notifies when an issue becomes blocked, once", () => {
  const working = build({ openIssues: [issue(1, ["in-progress"])] });
  const blocked = build({ openIssues: [issue(1, ["blocked"])] });
  expect(newsworthy(working, blocked, NOW).map((i) => i.status)).toEqual(["Blocked"]);
  expect(newsworthy(blocked, blocked, NOW)).toEqual([]);
});

test("notifies a fresh merge, not an old one or a repo that just appeared", () => {
  const merged = (minutes: number) =>
    build({
      closedIssues: [issue(1, [], { closedAt: ago(minutes) })],
      closedPulls: [pull(2, [], { ...branch, state: "MERGED", mergedAt: ago(minutes) })],
    });
  expect(newsworthy(build({}), merged(1), NOW)).toHaveLength(1);
  expect(newsworthy(build({}), merged(200), NOW)).toEqual([]);
  expect(newsworthy([], merged(1), NOW)).toEqual([]);
});

test("does not notify ordinary progress", () => {
  const queued = build({ openIssues: [issue(1, ["ready"])] });
  const working = build({ openIssues: [issue(1, ["in-progress"])] });
  expect(newsworthy(queued, working, NOW)).toEqual([]);
});
