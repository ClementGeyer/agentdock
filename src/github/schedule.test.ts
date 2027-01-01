import { describe, expect, test } from "vitest";
import { type Budget, dueRepos, nextDelay, type Watched } from "./schedule";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const inMinutes = (m: number) => new Date(NOW + m * MINUTE).toISOString();

const repo = (name: string, active: boolean, readAgo: number | null = 10 * SECOND): Watched => ({
  repo: name,
  active,
  readAt: readAgo === null ? null : NOW - readAgo,
});
const busy = repo("o/busy", true);
const quiet = repo("o/quiet", false);
const budget = (remaining: number, perRepo = 5, minutes = 60): Budget => ({
  remaining,
  resetAt: inMinutes(minutes),
  perRepo,
});
const delay = (o: Partial<Parameters<typeof nextDelay>[0]>) =>
  nextDelay({ watched: [busy], failures: 0, budget: null, now: NOW, ...o });
const due = (watched: Watched[], left: Budget | null = null) => dueRepos({ watched, budget: left, now: NOW });

describe("the time until the next refresh", () => {
  test("is short while something is active, whatever the number of quiet repos", () => {
    expect(delay({ watched: [busy] })).toBe(10 * SECOND);
    expect(delay({ watched: [quiet, quiet, busy] })).toBe(10 * SECOND);
    expect(delay({ watched: [quiet, quiet] })).toBe(30 * SECOND);
    expect(delay({ watched: [] })).toBe(30 * SECOND);
  });

  test("grows after failures, up to five minutes", () => {
    const after = (failures: number) => delay({ failures });
    expect([1, 2, 3, 20].map(after)).toEqual([10_000, 20_000, 40_000, 300_000]);
    // Nothing may be known yet: the network often comes after the start of the computer.
    expect(delay({ watched: [], failures: 1 })).toBe(10 * SECOND);
  });

  test("grows to keep part of the rate limit for other tools", () => {
    expect(delay({ budget: budget(4900) })).toBe(10 * SECOND);
    // An hour of it takes 1800 points, and 500 can be spent.
    expect(delay({ budget: budget(1500) })).toBe(36 * SECOND);
    for (const remaining of [1001, 1000, 900, 0]) {
      expect(delay({ budget: budget(remaining) }), String(remaining)).toBe(5 * MINUTE);
      expect(delay({ budget: budget(remaining, 5, 2) }), String(remaining)).toBe(2 * MINUTE);
    }
  });

  test("counts what the quiet repos take too, and only at their own pace", () => {
    // An hour takes 360 reads of the active one and 30 of each of the 12 quiet ones: 3600 points.
    const watched = [
      busy,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
      quiet,
    ];
    expect(delay({ watched, budget: budget(1000 + 3600) })).toBe(10 * SECOND);
    expect(delay({ watched, budget: budget(1000 + 1800) })).toBe(20 * SECOND);
    // At the pace of the active one, 13 repos would have taken 23400 points.
    expect(delay({ watched: watched.map(() => busy), budget: budget(1000 + 3600) })).toBe(65 * SECOND);
  });

  test("is back to normal once the limit is reset", () => {
    expect(delay({ budget: budget(0, 5, -1) })).toBe(10 * SECOND);
    expect(delay({ budget: budget(0, 5, 0.05) })).toBe(10 * SECOND);
  });
});

describe("the repos to read", () => {
  const MINUTES_2 = 2 * MINUTE;

  test("are the active ones each time, and a quiet one every two minutes", () => {
    expect(due([busy, quiet])).toEqual(["o/busy"]);
    expect(due([busy, repo("o/quiet", false, MINUTES_2 - 1)])).toEqual(["o/busy"]);
    expect(due([busy, repo("o/quiet", false, MINUTES_2)])).toEqual(["o/busy", "o/quiet"]);
    // A timer can be early by a millisecond.
    expect(due([repo("o/busy", true, 1)])).toEqual(["o/busy"]);
  });

  test("are all of them when none is active", () => {
    expect(due([quiet, repo("o/other", false)])).toEqual(["o/quiet", "o/other"]);
    expect(due([])).toEqual([]);
  });

  test("are first those that were never read", () => {
    expect(due([busy, repo("o/new", false, null)])).toEqual(["o/busy", "o/new"]);
  });

  test("slow down alike when little is left of the limit", () => {
    // Twice as slow: an hour of both takes 1950 points, and 975 are left.
    const left = budget(1975);
    expect(delay({ watched: [busy, quiet], budget: left })).toBe(20 * SECOND);
    expect(due([busy, repo("o/quiet", false, 2 * MINUTES_2 - 1)], left)).toEqual(["o/busy"]);
    expect(due([busy, repo("o/quiet", false, 2 * MINUTES_2)], left)).toEqual(["o/busy", "o/quiet"]);
    // At the slowest, there is no difference anymore.
    expect(due([busy, quiet], budget(900))).toEqual(["o/busy", "o/quiet"]);
  });
});
