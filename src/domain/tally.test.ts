import { expect, test } from "vitest";
import { ago, check, issue, NOW, pull, queuedRun, repo, run } from "./fixtures";
import { buildProject } from "./stage";
import { tally } from "./tally";

const read = (...repos: Parameters<typeof repo>[0][]) =>
  tally(
    repos.map((r) => buildProject(repo(r), NOW)),
    NOW,
  ).map((m) => `${m.count} ${m.kind}`);

test("adds up all projects, and counts a stuck task in its stage", () => {
  expect(
    read(
      {
        openIssues: [issue(1, ["in-progress"]), issue(2, ["ready"]), issue(3, ["blocked"])],
        openPulls: [pull(9, [check("ci", null)])],
      },
      { openIssues: [issue(4, ["in-progress"])], openPulls: [pull(8, [check("ci", "FAILURE")])] },
      { closedIssues: [issue(5, [], { closedAt: ago(5) }), issue(6, [], { closedAt: ago(50) })] },
    ),
  ).toEqual(["3 coding", "2 review", "1 done"]);
});

test("an icon only moves while one of its tasks does", () => {
  const still = (...repos: Parameters<typeof repo>[0][]) =>
    tally(
      repos.map((r) => buildProject(repo(r), NOW)),
      NOW,
    ).map((m) => `${m.count} ${m.kind}${m.still ? ", still" : ""}`);
  const failed = {
    openIssues: [issue(1, ["in-progress"])],
    runs: [run(1, "Issue 1", { status: "completed", conclusion: "failure" })],
  };
  const conflict = { openPulls: [pull(8, [], { mergeable: "CONFLICTING" })] };
  expect(still(failed, conflict)).toEqual(["1 coding, still", "1 review, still"]);
  const moving = { openIssues: [issue(2, ["in-progress"])], openPulls: [pull(9)] };
  expect(still(failed, conflict, moving)).toEqual(["2 coding", "2 review"]);
});

test("a queued task whose run waits for a runner counts, next to the work under way", () => {
  const openIssues = [issue(1, ["ready"]), issue(2, ["ready"]), issue(3, ["in-progress"])];
  const waiting = (minutes: number) => [queuedRun(5, "Issue 1", minutes, { name: "Next issue" })];
  expect(read({ openIssues, runs: waiting(1) })).toEqual(["1 coding"]);
  expect(read({ openIssues, runs: waiting(2) })).toEqual(["2 coding"]);
});

test("the queue only counts when nothing else happens", () => {
  expect(read({ openIssues: [issue(1, ["ready"]), issue(2, ["ready"])] })).toEqual(["2 queued"]);
  expect(read({ closedIssues: [issue(6, [], { closedAt: ago(50) })] })).toEqual([]);
});
