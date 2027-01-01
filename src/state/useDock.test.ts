// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ago, NOW, pull, repo } from "../domain/fixtures";
import { discover, fetchLive, type Live } from "../github/client";
import type { RepoData } from "../github/types";
import { DEFAULTS } from "./settings";
import { useDock } from "./useDock";

vi.mock("../platform", () => ({ inApp: true }));
vi.mock("../github/client", async (original) => ({
  ...(await original<typeof import("../github/client")>()),
  discover: vi.fn(),
  fetchLive: vi.fn(),
}));

let dock: ReturnType<typeof useDock> | undefined;
let root: Root;
function Dock() {
  dock = useDock(DEFAULTS);
  return null;
}

/** Plays GitHub: these are the repos that the account follows. */
function play(...repos: RepoData[]) {
  const answer = (asked: string[]): Live => ({
    data: repos.filter((r) => asked.includes(r.repo)),
    ...{ failed: [], error: null, budget: null },
  });
  const choices = repos.map((r) => ({ repo: r.repo, auto: true }));
  vi.mocked(discover).mockResolvedValue({ login: "clementgeyer", repos: choices });
  vi.mocked(fetchLive).mockImplementation(async (asked) => answer(asked));
  return answer;
}
const start = () => act(async () => root.render(createElement(Dock)));
const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
/** The repos of each refresh since the last call. */
function asked() {
  const calls = vi.mocked(fetchLive).mock.calls.map(([repos]) => repos.join(" "));
  vi.mocked(fetchLive).mockClear();
  return calls;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ now: NOW });
  vi.mocked(fetchLive).mockReset();
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

test("the login that GitHub gives for the viewer names them You", async () => {
  const by = (login: string, name: string) => ({ author: { __typename: "User", login, name } });
  const openPulls = [pull(1, [], by("sarahc", "Sarah Chen")), pull(2, [], by("ClementGeyer", "Clément"))];
  play(repo({ openPulls }));
  await start();
  const people = dock?.projects?.[0]?.items.map((i) => [i.number, i.person?.name]);
  expect(asked()).toEqual(["o/app"]);
  expect(Object.fromEntries(people ?? [])).toEqual({ 1: "Sarah", 2: "You" });
});

describe("the refresh loop", () => {
  const busy = repo({ repo: "o/busy", openPulls: [pull(1)] });
  const quiet = repo({ repo: "o/quiet" });
  const tooHeavy = { kind: "github" as const, message: "Too heavy" };
  const names = () => dock?.projects?.map((p) => p.repo);

  test("reads an active repo every 10 seconds, and a quiet one every two minutes, without hiding it", async () => {
    play(busy, quiet);
    await start();
    expect(asked()).toEqual(["o/busy o/quiet"]);
    await wait(110);
    expect(asked()).toEqual(Array(11).fill("o/busy"));
    expect(names()).toEqual(["o/busy", "o/quiet"]);
    await wait(10);
    expect(asked()).toEqual(["o/busy o/quiet"]);
  });

  test("reads all of them every 30 seconds while nothing moves, then speeds up for the one that wakes up", async () => {
    const other = repo({ repo: "o/other" });
    play(quiet, other);
    await start();
    await wait(60);
    expect(asked()).toEqual(Array(3).fill("o/quiet o/other"));
    play({ ...quiet, openPulls: [pull(1)] }, other);
    await wait(30);
    expect(asked()).toEqual(["o/quiet o/other"]);
    await wait(20);
    expect(asked()).toEqual(["o/quiet", "o/quiet"]);
  });

  test("moves the time of a repo that it does not read", async () => {
    // A draft is stuck after three days: one minute from now.
    const draft = pull(2, [], { isDraft: true, createdAt: ago(3 * 24 * 60 - 1) });
    play(busy, repo({ repo: "o/draft", openPulls: [draft] }));
    await start();
    const reason = () => dock?.projects?.find((p) => p.repo === "o/draft")?.items[0]?.stuckReason;
    expect(reason()).toBeNull();
    await wait(60);
    expect(reason()).toBe("draft for 3 days");
  });

  test("keeps what was known of the repos whose request fails, says so and slows down", async () => {
    const answer = play(busy, quiet);
    await start();
    const syncedAt = dock?.syncedAt;
    vi.mocked(fetchLive).mockImplementation(async () => ({
      ...answer(["o/quiet"]),
      failed: ["o/busy"],
      error: tooHeavy,
    }));
    await wait(10);
    expect(names()).toEqual(["o/busy", "o/quiet"]);
    expect(dock).toMatchObject({ error: tooHeavy, syncedAt });
    asked();
    await wait(10 + 20);
    expect(asked()).toHaveLength(2);
    await wait(39);
    expect(asked()).toHaveLength(0);

    play(busy, quiet);
    await wait(1);
    expect(dock?.error).toBeNull();
    expect(dock?.syncedAt).toBeGreaterThan(syncedAt ?? 0);
  });

  test("Try again reads everything at once, and still shows what was known if it fails", async () => {
    play(busy, quiet);
    await start();
    asked();
    const failed = ["o/busy", "o/quiet"];
    vi.mocked(fetchLive).mockResolvedValue({ data: [], failed, error: tooHeavy, budget: null });
    await act(async () => dock?.refresh());
    expect(asked()).toEqual(["o/busy o/quiet"]);
    expect(names()).toEqual(["o/busy", "o/quiet"]);
    expect(dock?.error).toEqual(tooHeavy);
  });

  test("forgets a repo that the account cannot see anymore", async () => {
    const answer = play(busy, quiet);
    await start();
    vi.mocked(fetchLive).mockImplementation(async (repos) => answer(repos.filter((r) => r !== "o/busy")));
    await wait(10);
    expect(names()).toEqual(["o/quiet"]);
  });

  test("slows down with what is left of the limit", async () => {
    const answer = play(busy);
    const resetAt = new Date(NOW + 60 * 60_000).toISOString();
    vi.mocked(fetchLive).mockImplementation(async (repos) => ({
      ...answer(repos),
      budget: { remaining: 1_000, resetAt, perRepo: 3 },
    }));
    await start();
    asked();
    await wait(299);
    expect(asked()).toEqual([]);
    await wait(1);
    expect(asked()).toEqual(["o/busy"]);
  });
});
