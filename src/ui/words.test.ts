import { expect, test } from "vitest";
import type { Item, Project, Stage } from "../domain/model";
import { elapsed, fullTitle, monogram, reference, summary, trackFill } from "./words";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const before = (s: number) => new Date(NOW - s * 1000).toISOString();
const item = (stage: Stage, more: Partial<Item> = {}): Item => ({
  key: "o/app#1",
  repo: "o/app",
  number: 1,
  title: "Issue",
  url: "",
  stage,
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
const project = (...items: Item[]): Project => ({ repo: "o/app", name: "app", url: "", items, backlog: 0 });

test("elapsed time", () => {
  expect([5, 65, 3700, 200_000].map((s) => elapsed(before(s), NOW))).toEqual(["now", "1m", "1h", "2d"]);
  expect([5, 65].map((s) => elapsed(before(s), NOW, true))).toEqual(["5s", "1m 05s"]);
  expect(elapsed(before(-30), NOW)).toBe("now");
});

test("the headline says what matters first", () => {
  expect(summary([project(item("coding"), item("attention"), item("review"), item("queued"))], NOW)).toBe(
    "1 needs you, 1 coding, 1 in review",
  );
  const old = item("merged", { since: before(3600) });
  expect(summary([project(item("queued"), old)], NOW)).toBe("1 queued");
  expect(summary([project(item("queued"), item("merged"))], NOW)).toBe("1 just done, 1 queued");
  expect(summary([project(old)], NOW)).toBe("All quiet");
});

test("a task goes by its PR number once it has one", () => {
  const withPull = item("merged", { number: 17, pull: { number: 18, url: "" } });
  expect([reference(item("coding")), reference(withPull)]).toEqual(["#1", "PR #18"]);
  expect([fullTitle(item("coding")), fullTitle(withPull)]).toEqual(["Issue", "Issue (issue #17)"]);
});

test("monograms", () => {
  expect(["velo-noir", "agentdock", "portfolio_2026"].map(monogram)).toEqual(["VN", "AG", "PO"]);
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
