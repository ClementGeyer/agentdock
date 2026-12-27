import { expect, test } from "vitest";
import { ago, check, issue, NOW, pull, queuedRun, repo, run } from "./fixtures";
import { buildProject } from "./stage";
import { type MarkKind, segments, tally } from "./tally";

const read = (...repos: Parameters<typeof repo>[0][]) =>
  tally(
    repos.map((r) => buildProject(repo(r), NOW)),
    NOW,
  ).map((m) => `${m.count} ${m.kind}`);

test("adds up all projects, most urgent first", () => {
  expect(
    read(
      {
        openIssues: [issue(1, ["in-progress"]), issue(2, ["ready"]), issue(3, ["blocked"])],
        openPulls: [pull(9, [check("ci", null)])],
      },
      { openIssues: [issue(4, ["in-progress"])], openPulls: [pull(8, [check("ci", "FAILURE")])] },
      { closedIssues: [issue(5, [], { closedAt: ago(5) }), issue(6, [], { closedAt: ago(50) })] },
    ),
  ).toEqual(["1 broken", "1 answer", "2 coding", "1 review", "1 done"]);
});

test("failures and conflicts are broken, questions and drafts wait for an answer", () => {
  expect(
    read({
      openIssues: [issue(1, ["in-progress"])],
      openPulls: [
        pull(8, [], { mergeable: "CONFLICTING" }),
        pull(9, [], { isDraft: true, headRefName: "claude/x" }),
      ],
      runs: [run(1, "Issue 1", { status: "completed", conclusion: "failure" })],
    }),
  ).toEqual(["2 broken", "1 answer"]);
  // A blocked issue waits for an answer even when its pull request also fails.
  expect(
    read({
      openIssues: [issue(1, ["blocked"])],
      openPulls: [pull(8, [check("ci", "FAILURE")], { body: "Closes #1" })],
    }),
  ).toEqual(["1 answer"]);
});

test("a queued task whose run waits for a runner counts, next to the work under way", () => {
  const openIssues = [issue(1, ["ready"]), issue(2, ["ready"]), issue(3, ["in-progress"])];
  const waiting = (minutes: number) => [queuedRun(5, "Issue 1", minutes, { name: "Next issue" })];
  expect(read({ openIssues, runs: waiting(1) })).toEqual(["1 coding"]);
  expect(read({ openIssues, runs: waiting(2) })).toEqual(["1 broken", "1 coding"]);
});

test("the queue only counts when nothing else happens", () => {
  expect(read({ openIssues: [issue(1, ["ready"]), issue(2, ["ready"])] })).toEqual(["2 queued"]);
  expect(read({ closedIssues: [issue(6, [], { closedAt: ago(50) })] })).toEqual([]);
});

test("the closed bar folds failures and questions into needs input, and keeps every other state apart", () => {
  const short = (...marks: [MarkKind, number][]) =>
    segments(marks.map(([kind, count]) => ({ kind, count }))).map((s) => `${s.count} ${s.state}`);
  expect(short(["broken", 1], ["answer", 2], ["coding", 3], ["review", 1], ["done", 5])).toEqual([
    "3 input",
    "3 coding",
    "1 review",
    "5 done",
  ]);
  expect(short(["coding", 2], ["review", 1], ["done", 4])).toEqual(["2 coding", "1 review", "4 done"]);
  expect(short(["answer", 1], ["review", 2])).toEqual(["1 input", "2 review"]);
  expect(short(["review", 2])).toEqual(["2 review"]);
  expect(short(["queued", 2])).toEqual(["2 queued"]);
  expect(short()).toEqual([]);
});
