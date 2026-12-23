import { expect, test } from "vitest";
import { ago, issue, NOW, pull, repo } from "./fixtures";
import { fold } from "./fold";
import { buildProject } from "./stage";

const done = (number: number, minutes: number) => issue(number, [], { closedAt: ago(minutes) });
const project = buildProject(
  repo({
    openIssues: [issue(1, ["in-progress"]), issue(2, ["ready"]), issue(3, ["ready"]), issue(4, ["ready"])],
    closedIssues: [done(5, 3), done(6, 29), done(7, 31)],
    closedPulls: [pull(9, [], { state: "MERGED", mergedAt: ago(3), headRefName: "claude/issue-5-x" })],
  }),
  NOW,
);

test("finished work stays for 30 minutes, after what is live and queued", () => {
  const { shown, hidden } = fold(project, NOW);
  expect(shown.map((i) => i.number)).toEqual([1, 2, 3, 5, 6]);
  expect(hidden).toBe("1 more queued, 1 more done today");
});

test("then it folds by itself", () => {
  const { shown, hidden } = fold(project, NOW + 30 * 60_000);
  expect(shown.map((i) => i.number)).toEqual([1, 2, 3]);
  expect(hidden).toBe("1 more queued, 3 done today");
});
