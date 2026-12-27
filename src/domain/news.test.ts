import { expect, test } from "vitest";
import type { RepoData } from "../github/types";
import { ago, issue, NOW, pull, repo } from "./fixtures";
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

test("does not notify ordinary progress", () => {
  const queued = build({ openIssues: [issue(1, ["ready"])] });
  const working = build({ openIssues: [issue(1, ["in-progress"])] });
  expect(newsworthy(queued, working, NOW)).toEqual([]);
});
