// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LiveSession } from "../domain/live";
import { readGrokBuildAgents, readLocalAgents, saveGrokBuildKey } from "../platform";
import { useLive } from "./useLive";

vi.mock("../platform", () => ({
  inApp: true,
  readLocalAgents: vi.fn(),
  readGrokBuildAgents: vi.fn(),
  saveGrokBuildKey: vi.fn(),
}));

const session = (id: string) => ({ id }) as LiveSession;
const cloud = (hasKey: boolean, ...ids: string[]) => ({ hasKey, problem: null, sessions: ids.map(session) });
let root: Root;
let live: ReturnType<typeof useLive>;
function Probe() {
  live = useLive();
  return null;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ids = () => live.sessions.map((s) => s.id);

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  vi.mocked(readLocalAgents)
    .mockReset()
    .mockResolvedValue([session("local")]);
  vi.mocked(readGrokBuildAgents).mockReset().mockResolvedValue(cloud(false));
  vi.mocked(saveGrokBuildKey).mockReset().mockResolvedValue();
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Probe)));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

test("the files are read every 5 seconds and Grok Build every 30, until the dock is gone", async () => {
  expect(ids()).toEqual(["local"]);
  await wait(30_000);
  expect(readLocalAgents).toHaveBeenCalledTimes(7);
  expect(readGrokBuildAgents).toHaveBeenCalledTimes(2);
  act(() => root.unmount());
  await wait(60_000);
  expect(readLocalAgents).toHaveBeenCalledTimes(7);
  root = createRoot(document.createElement("div"));
});

test("one source that fails hides neither the other nor what was known, and is read again", async () => {
  vi.mocked(readGrokBuildAgents).mockRejectedValue("no");
  vi.mocked(readLocalAgents)
    .mockRejectedValueOnce("no")
    .mockResolvedValue([session("later")]);
  const before = live.readAt;
  await wait(5_000);
  expect(ids()).toEqual(["local"]);
  // The time still goes on, so that it ends.
  expect(live.readAt).toBeGreaterThan(before);
  await wait(5_000);
  expect(ids()).toEqual(["later"]);
});

test("a new key shows its agents at once, and without it they are gone", async () => {
  vi.mocked(readGrokBuildAgents).mockResolvedValue(cloud(true, "cloud"));
  await act(async () => expect(await live.grokBuild.save("key_1")).toBeNull());
  expect(saveGrokBuildKey).toHaveBeenLastCalledWith("key_1");
  expect([live.grokBuild.hasKey, ids()]).toEqual([true, ["local", "cloud"]]);
  // Nothing that the page keeps holds the key.
  expect(JSON.stringify(live)).not.toContain("key_1");

  vi.mocked(readGrokBuildAgents).mockResolvedValue(cloud(false));
  await act(async () => expect(await live.grokBuild.save(null)).toBeNull());
  expect([live.grokBuild.hasKey, ids()]).toEqual([false, ["local"]]);
});

test("a key that is not saved says why", async () => {
  vi.mocked(saveGrokBuildKey).mockRejectedValue("notAKey");
  await act(async () => expect(await live.grokBuild.save("x")).toBe("notAKey"));
  expect(live.grokBuild.hasKey).toBe(false);
});
