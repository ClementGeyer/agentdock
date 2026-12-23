import { expect, test } from "vitest";
import { ago, issue, NOW, pull, repo } from "./fixtures";
import { fold, isCrowded, isIdle, timeLeft } from "./fold";
import type { Item } from "./model";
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

const numbers = (now: number) =>
  Object.values(fold(project, now)).map((items: Item[]) => items.map((i) => i.number));

test("splits a project into active, queued, just finished and older", () => {
  expect(numbers(NOW)).toEqual([[1], [2, 3, 4], [5, 6], [7]]);
  expect(numbers(NOW + 30 * 60_000)).toEqual([[1], [2, 3, 4], [], [5, 6, 7]]);
});

test("the time a finished task has left", () => {
  const at = (minutes: number) => timeLeft({ since: ago(minutes) } as Item, NOW);
  expect([-1, 0, 15, 30, 90].map(at)).toEqual([1, 1, 0.5, 0, 0]);
});

test("a project is idle once its last finished task folds", () => {
  const finished = buildProject(repo({ closedIssues: [done(5, 3)] }), NOW);
  expect([isIdle(finished, NOW), isIdle(finished, NOW + 30 * 60_000)]).toEqual([false, true]);
  expect(isIdle(buildProject(repo(), NOW), NOW)).toBe(true);
  expect(isIdle(buildProject(repo({ openIssues: [issue(1, ["ready"])] }), NOW), NOW)).toBe(false);
});

test("more than three active tasks, in all projects, are a crowd", () => {
  const busy = (...n: number[]) =>
    buildProject(repo({ openIssues: n.map((i) => issue(i, ["in-progress"])) }), NOW);
  expect([isCrowded([busy(1, 2), busy(3)]), isCrowded([busy(1, 2), busy(3, 4)])]).toEqual([false, true]);
  expect(isCrowded([project])).toBe(false);
});
