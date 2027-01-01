import { expect, test } from "vitest";
import type { RepoData } from "../github/types";
import { ago, commit, issue, NOW, pull, queuedRun, repo, run } from "./fixtures";
import { newsworthy } from "./news";
import { buildProject } from "./stage";

const build = (more: Partial<RepoData>) => [buildProject(repo(more), NOW)];
const branch = { headRefName: "claude/issue-1-x" };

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

test("notifies a merge once, before and after its issue is closed", () => {
  const closedPulls = [pull(2, [], { ...branch, state: "MERGED", mergedAt: ago(1) })];
  const working = build({ openIssues: [issue(1, ["in-progress"])] });
  const merged = build({ openIssues: [issue(1, ["in-progress"])], closedPulls });
  const closed = build({ closedIssues: [issue(1, [], { closedAt: ago(0) })], closedPulls });
  expect(newsworthy(working, merged, NOW).map((i) => i.number)).toEqual([1]);
  expect(newsworthy(merged, closed, NOW)).toEqual([]);
});

test("notifies a run that waits for a runner, once, however long it waits", () => {
  const waiting = (minutes: number, status = "queued") =>
    build({ openIssues: [issue(1, ["ready"])], runs: [queuedRun(5, "Issue 1", minutes, { status })] });
  expect(newsworthy(waiting(1), waiting(2), NOW).map((i) => i.status)).toEqual(["Waiting for runner"]);
  expect(newsworthy(waiting(2), waiting(40), NOW)).toEqual([]);
  expect(newsworthy(waiting(40), waiting(41, "in_progress"), NOW)).toEqual([]);
});

test("notifies a failed run, a question and a conflict, but not a task that only got old", () => {
  const at = { updatedAt: ago(30) };
  const working = build({ openIssues: [issue(1, ["in-progress"], at)] });
  const failed = run(5, "Issue 1", { status: "completed", conclusion: "failure" });
  const after = (more: Partial<RepoData>) => newsworthy(working, build(more), NOW).map((i) => i.status);
  expect(after({ openIssues: [issue(1, ["in-progress"], at)], runs: [failed] })).toEqual(["Run failed"]);
  const conflict = pull(2, [], { ...branch, mergeable: "CONFLICTING" });
  expect(after({ openIssues: [issue(1, ["in-progress"], at)], openPulls: [conflict] })).toEqual([
    "Merge conflict",
  ]);
  expect(after({ openIssues: [issue(1, ["in-progress"], { updatedAt: ago(121) })] })).toEqual([]);
  const draft = pull(2, [], { ...branch, isDraft: true, createdAt: ago(6 * 24 * 60) });
  expect(after({ openIssues: [issue(1, ["in-progress"], at)], openPulls: [draft] })).toEqual([]);
});

test("does not notify a commit, by an AI or by hand", () => {
  const commits = [commit("b", 1, null, "x\n\nCo-Authored-By: Claude <a@b>"), commit("a", 2, null)];
  const working = build({ branches: [{ name: "main", commits, hasOlder: false }] });
  expect(newsworthy(build({}), working, NOW)).toEqual([]);
  expect(newsworthy(working, build({}), NOW)).toEqual([]);
});

test("does not notify ordinary progress", () => {
  const queued = build({ openIssues: [issue(1, ["ready"])] });
  const working = build({ openIssues: [issue(1, ["in-progress"])] });
  expect(newsworthy(queued, working, NOW)).toEqual([]);
});
