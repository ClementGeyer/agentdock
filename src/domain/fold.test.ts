import { expect, test } from "vitest";
import { ago, issue, NOW, pull, repo } from "./fixtures";
import { fold, isIdle, isMoving } from "./fold";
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

test("splits a project into active, queued and just finished", () => {
  expect(numbers(NOW)).toEqual([[1], [2, 3, 4], [5, 6]]);
  expect(numbers(NOW + 30 * 60_000)).toEqual([[1], [2, 3, 4], []]);
});

test("shows the three latest finished tasks", () => {
  const busy = buildProject(repo({ closedIssues: [5, 1, 4, 2, 3].map((n) => done(n, n)) }), NOW);
  expect(fold(busy, NOW).done.map((i) => i.number)).toEqual([1, 2, 3]);
});

test("a project is idle once its last finished task folds", () => {
  const finished = buildProject(repo({ closedIssues: [done(5, 3)] }), NOW);
  expect([isIdle(finished, NOW), isIdle(finished, NOW + 30 * 60_000)]).toEqual([false, true]);
  expect(isIdle(buildProject(repo(), NOW), NOW)).toBe(true);
  expect(isIdle(buildProject(repo({ openIssues: [issue(1, ["ready"])] }), NOW), NOW)).toBe(false);
});

test("a project moves while something is coded or reviewed, not when all of it is stuck, queued or finished", () => {
  const moving = (more: Parameters<typeof repo>[0]) => isMoving(buildProject(repo(more), NOW), NOW);
  expect(moving({ openIssues: [issue(1, ["in-progress"])] })).toBe(true);
  expect(moving({ openPulls: [pull(1)] })).toBe(true);
  const stuck = {
    openIssues: [issue(1, ["blocked"])],
    openPulls: [pull(2, [], { mergeable: "CONFLICTING" })],
  };
  expect(moving(stuck)).toBe(false);
  expect(moving({ ...stuck, openPulls: [...stuck.openPulls, pull(3)] })).toBe(true);
  expect(moving({ openIssues: [issue(1, ["ready"])], closedIssues: [done(5, 3)] })).toBe(false);
  // The next task often starts after a push, such as a merge.
  expect([0, 4.9, 5, 60].map((minutes) => moving({ ...stuck, pushedAt: ago(minutes) }))).toEqual([
    true,
    true,
    false,
    false,
  ]);
});
