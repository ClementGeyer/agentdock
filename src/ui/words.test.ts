import { expect, test } from "vitest";
import type { Item, Stage } from "../domain/model";
import {
  agentName,
  allAsleepLabel,
  asleepLabel,
  autostartLabel,
  elapsed,
  fullTitle,
  lastWorkLabel,
  markLabel,
  reference,
  trackFill,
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
  broken: false,
  status: "",
  detail: null,
  since: before(0),
  agent: null,
  progress: null,
  pull: null,
  checks: [],
  runUrl: null,
  ...more,
});

test("elapsed time", () => {
  expect([5, 65, 3700, 200_000].map((s) => elapsed(before(s), NOW))).toEqual(["now", "1m", "1h", "2d"]);
  expect([5, 65].map((s) => elapsed(before(s), NOW, true))).toEqual(["5s", "1m 05s"]);
  expect(elapsed(before(-30), NOW)).toBe("now");
});

test("marks have words for tooltips and screen readers", () => {
  expect([markLabel("answer", 1), markLabel("coding", 3)]).toEqual([
    "1 task needs you",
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

test("an AI goes by its name, its model and its effort", () => {
  const name = (model: string | null, effort: string | null) => agentName({ name: "Claude", model, effort });
  expect(name("Opus 5.6", "xhigh")).toBe("Claude Opus 5.6 · xhigh");
  expect(name("Opus 5.6", null)).toBe("Claude Opus 5.6");
  expect(name(null, "xhigh")).toBe("Claude");
  expect(name(null, null)).toBe("Claude");
});

test("a task goes by its PR number once it has one", () => {
  const withPull = item("merged", { number: 17, pull: { number: 18, url: "" } });
  expect([reference(item("coding")), reference(withPull)]).toEqual(["#1", "PR #18"]);
  expect([fullTitle(item("coding")), fullTitle(withPull)]).toEqual(["Issue", "Issue (issue #17)"]);
});

test("the track fills with the checklist, then the checks", () => {
  const progress = { done: 1, total: 4, current: "x" };
  const pull = { number: 2, url: "" };
  const checks = [
    { name: "ci", state: "passed" as const, url: null },
    { name: "review", state: "running" as const, url: null },
  ];
  expect(trackFill(item("queued"))).toEqual([0, 0, 0, 0]);
  expect(trackFill(item("coding", { progress }))).toEqual([1, 0.25, 0, 0]);
  expect(trackFill(item("review", { pull, checks }))).toEqual([1, 1, 0.5, 0]);
  expect(trackFill(item("attention", { pull }))).toEqual([1, 1, 0, 0]);
  expect(trackFill(item("merged"))).toEqual([1, 1, 1, 1]);
});

test("the start with the system has the words of each system", () => {
  expect(autostartLabel("windows")).toBe("Start with Windows");
  expect(autostartLabel("macos")).toBe("Start at login");
  expect(autostartLabel("linux")).toBe("Start at login");
});
