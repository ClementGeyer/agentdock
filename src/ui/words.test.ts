import { expect, test } from "vitest";
import type { Item, Stage } from "../domain/model";
import {
  activeLabel,
  allAsleepLabel,
  asleepLabel,
  autostartLabel,
  elapsed,
  fullLine,
  fullTitle,
  handCommitsLabel,
  lastWorkLabel,
  markLabel,
  overlapLabel,
  workLabel,
} from "./words";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const before = (s: number) => new Date(NOW - s * 1000).toISOString();
const item = (stage: Stage, more: Partial<Item> = {}): Item => ({
  key: "o/app#1",
  repo: "o/app",
  number: 1,
  title: "Issue",
  url: "",
  stage,
  stuck: false,
  stuckReason: null,
  stale: false,
  status: "",
  detail: null,
  since: before(0),
  agent: null,
  progress: null,
  pull: null,
  ref: "#1",
  runUrl: null,
  ...more,
});

test("elapsed time", () => {
  expect([5, 65, 3700, 200_000].map((s) => elapsed(before(s), NOW))).toEqual(["now", "1m", "1h", "2d"]);
  expect([5, 65].map((s) => elapsed(before(s), NOW, true))).toEqual(["5s", "1m 05s"]);
  expect(elapsed(before(-30), NOW)).toBe("now");
});

test("marks have words for tooltips and screen readers", () => {
  expect([markLabel("review", 1), markLabel("coding", 3)]).toEqual([
    "1 task in review",
    "3 tasks being coded",
  ]);
});

test("projects with nothing to show are asleep", () => {
  expect([asleepLabel(3), asleepLabel(1), asleepLabel(0)]).toEqual(["3 asleep", "1 asleep", "All asleep"]);
  expect([allAsleepLabel(3), allAsleepLabel(0)]).toEqual(["All asleep, 3 asleep", "All asleep"]);
});

test("the queue is counted in words", () => {
  expect([markLabel("queued", 1), markLabel("queued", 3)]).toEqual(["1 task in queue", "3 tasks in queue"]);
});

test("the last work is a time ago, in days after 24 hours", () => {
  const [minute, hour, day] = [60, 3600, 86_400];
  const words = [
    [0, "just now"],
    [minute - 1, "just now"],
    [minute, "1m ago"],
    [12 * minute, "12m ago"],
    [hour, "1h ago"],
    [3 * hour, "3h ago"],
    [day - 1, "23h ago"],
    [day, "1d ago"],
    [2 * day, "2d ago"],
    [40 * day, "40d ago"],
  ] as const;
  expect(words.map(([s]) => lastWorkLabel(before(s), NOW))).toEqual(words.map(([, label]) => label));
  // The clock of GitHub can be a little ahead.
  expect(lastWorkLabel(before(-30), NOW)).toBe("just now");
  expect(lastWorkLabel(null, NOW)).toBe("No agent runs yet");
});

const sarah = { login: "sarahc", name: "Sarah" };
const copilot = { name: "Copilot", model: null, effort: null };

test("the second row says who, with which AI, and what is happening", () => {
  const you = { login: "ClementGeyer", name: "You" };
  const claude = { name: "Claude Code", model: "Opus 5.6", effort: "xhigh" };
  const progress = { done: 1, total: 4, current: "Run the unit tests" };
  const words = (stage: Stage, more: Partial<Item>) => workLabel(item(stage, more), NOW);

  const coding = { person: you, agent: claude, status: "Coding" };
  expect(words("coding", coding)).toBe("You · Claude Code · coding");
  expect(words("coding", { ...coding, progress })).toBe("You · Claude Code · Run the unit tests");
  expect(words("coding", { ...coding, progress: { ...progress, current: null } })).toBe(
    "You · Claude Code · coding",
  );
  expect(words("review", { person: sarah, agent: copilot, status: "In review" })).toBe(
    "Sarah · Copilot · in review",
  );
  expect(words("coding", { status: "Fixing the PR" })).toBe("fixing the PR");
  const merged = { person: you, agent: claude, status: "Merged", since: before(300) };
  expect(words("merged", merged)).toBe("You · Claude Code · merged 5m ago");
});

test("commits are counted, with the time of the last one and a plus when there can be more", () => {
  const you = { login: "ClementGeyer", name: "You" };
  const claude = { name: "Claude Code", model: null, effort: null };
  const words = (count: number, more = false) =>
    workLabel(
      item("coding", { person: you, agent: claude, since: before(240), pushed: { count, more } }),
      NOW,
    );
  expect(words(12)).toBe("You · Claude Code · 12 commits · pushed 4m ago");
  expect(words(1)).toBe("You · Claude Code · 1 commit · pushed 4m ago");
  expect(words(30, true)).toBe("You · Claude Code · 30+ commits · pushed 4m ago");

  const byHand = { person: you, branch: "main", since: before(0), count: 2, more: false };
  expect(handCommitsLabel(byHand)).toBe("You pushed 2 commits to main");
  expect(handCommitsLabel({ ...byHand, person: sarah, count: 1 })).toBe("Sarah pushed 1 commit to main");
  expect(handCommitsLabel({ ...byHand, person: null, branch: "debug" })).toBe("2 commits pushed to debug");
});

test("a stuck task says why instead, and nobody is invented", () => {
  const stuck = { stuck: true, status: "Merge conflict", stuckReason: "merge conflict" };
  const progress = { done: 1, total: 4, current: "Add tests" };
  const words = (more: Partial<Item>) => workLabel(item("review", { ...stuck, ...more }), NOW);
  expect(words({ person: sarah, agent: copilot, progress })).toBe("Sarah · Copilot · merge conflict");
  expect(words({ person: sarah })).toBe("Sarah · merge conflict");
  expect(words({ person: null, agent: copilot })).toBe("Copilot · merge conflict");
  expect(words({})).toBe("merge conflict");
});

test("someone else on the same file ends the row, and what has no room is in the tooltip", () => {
  const you = { login: "ClementGeyer", name: "You" };
  const claude = { name: "Claude Code", model: null, effort: null };
  const pushed = { count: 6, more: false };
  const session = { person: you, agent: claude, since: before(660), pushed, overlapWith: "Sarah" };
  const words = (line: Item) => [workLabel(line, NOW), overlapLabel(line), fullLine(line, NOW).split("\n")];
  expect(words(item("coding", session))).toEqual([
    "You · Claude Code · 6 commits",
    "also edited by Sarah",
    ["Issue", "You · Claude Code · 6 commits · also edited by Sarah", "pushed 11m ago"],
  ]);
  // A stuck line only says why it is stuck.
  const stuck = { stuck: true, stuckReason: "merge conflict", person: sarah, overlapWith: "you" };
  expect(words(item("review", stuck))).toEqual([
    "Sarah · merge conflict",
    null,
    ["Issue", "Sarah · merge conflict", "also edited by you"],
  ]);
  expect(overlapLabel(item("review", { status: "In review" }))).toBeNull();
});

test("the tooltip has both rows in full, then what they leave out", () => {
  const withPull = { number: 17, pull: { number: 18, url: "" } };
  expect([fullTitle(item("coding")), fullTitle(item("merged", withPull))]).toEqual([
    "Issue",
    "Issue (issue #17)",
  ]);
  const agent = (model: string | null, effort: string | null) => ({ name: "Claude Code", model, effort });
  const lines = (more: Partial<Item>) =>
    fullLine(item("review", { status: "Checks running", ...more }), NOW).split("\n");
  expect(lines({ ...withPull, detail: "ci", person: sarah, agent: agent("Opus 5.6", "xhigh") })).toEqual([
    "Issue (issue #17)",
    "Sarah · Claude Code · checks running",
    "ci",
    "Opus 5.6 · xhigh",
  ]);
  expect(lines({ agent: agent("Opus 5.6", null) }).at(-1)).toBe("Opus 5.6");
  // An effort says nothing without its model.
  expect(lines({ agent: agent(null, "xhigh") })).toEqual(["Issue", "Claude Code · checks running"]);
});

test("the page of a project counts its active runs", () => {
  expect([0, 1, 5].map(activeLabel)).toEqual(["No active runs", "1 active run", "5 active runs"]);
});

test("the start with the system has the words of each system", () => {
  expect(autostartLabel("windows")).toBe("Start with Windows");
  expect(autostartLabel("macos")).toBe("Start at login");
  expect(autostartLabel("linux")).toBe("Start at login");
});
