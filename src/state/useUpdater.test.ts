import { check, type DownloadEvent } from "@tauri-apps/plugin-updater";
import { beforeEach, expect, test, vi } from "vitest";
import { version } from "../../package.json";
import { type UpdateState, updateRow } from "../domain/update";
import { restartApp } from "../platform";
import { installUpdate, lookForUpdate } from "./useUpdater";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));
vi.mock("../platform", () => ({ restartApp: vi.fn(async () => {}) }));

const NEWER = "999.0.0";
let saved: Record<string, string>;

beforeEach(() => {
  saved = {};
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved[key] ?? null,
    setItem: (key: string, value: string) => {
      saved[key] = value;
    },
  });
  vi.mocked(check).mockReset();
  vi.mocked(restartApp).mockClear();
});

/** GitHub answers with an update, whose download sends these events. */
const release = (events: DownloadEvent[] = [], error?: Error) => {
  const update = {
    version: NEWER,
    close: vi.fn(async () => {}),
    downloadAndInstall: vi.fn(async (onEvent: (e: DownloadEvent) => void) => {
      events.forEach(onEvent);
      if (error) throw error;
    }),
  };
  vi.mocked(check).mockResolvedValue(update as unknown as Awaited<ReturnType<typeof check>>);
  return update;
};
const fails = () => vi.mocked(check).mockRejectedValue("Could not fetch a valid release JSON");

/** Everything the row says during a task, its button or its words. `asked`: by hand, not in the background. */
async function rows(task: typeof lookForUpdate, asked = false) {
  const seen: (string | undefined)[] = [];
  await task((state: UpdateState) => {
    const { words, action } = updateRow(state, version, asked);
    seen.push(words ?? action?.label);
  });
  return seen;
}
const memory = () => JSON.parse(saved["agentdock:update"] ?? "null");

test("a check tells whether there is an update, and remembers it", async () => {
  vi.mocked(check).mockResolvedValue(null);
  expect(await rows(lookForUpdate, true)).toEqual(["Checking for updates", `Up to date (v${version})`]);
  expect(await rows(lookForUpdate)).toEqual(["Checking for updates", "Check for updates"]);
  expect(memory()).toEqual({ at: expect.any(Number), latest: version });

  const update = release();
  expect(await rows(lookForUpdate)).toEqual(["Checking for updates", `Update to ${NEWER}`]);
  expect(memory().latest).toBe(NEWER);
  expect(update.close).toHaveBeenCalled();
  expect(update.downloadAndInstall).not.toHaveBeenCalled();
});

test("a failed check says nothing, counts as a check and keeps an update already found", async () => {
  fails();
  expect(await rows(lookForUpdate, true)).toEqual(["Checking for updates", "Check for updates"]);
  expect(memory()).toEqual({ at: expect.any(Number), latest: null });

  release();
  await rows(lookForUpdate);
  fails();
  expect(await rows(lookForUpdate)).toEqual(["Checking for updates", `Update to ${NEWER}`]);
});

test("the updater is never given a header, so never the GitHub token", async () => {
  const update = release();
  await rows(lookForUpdate);
  await rows(installUpdate);
  const options = [...vi.mocked(check).mock.calls.flat(), ...update.downloadAndInstall.mock.calls.flat()];
  expect(options.filter((o) => typeof o === "object")).toEqual([
    { timeout: 30_000 },
    { timeout: 30_000 },
    { timeout: 600_000 },
  ]);
});

test("installing says how far it is", async () => {
  release([
    { event: "Started", data: { contentLength: 200 } },
    { event: "Progress", data: { chunkLength: 90 } },
    { event: "Progress", data: { chunkLength: 110 } },
    { event: "Finished" },
  ]);
  expect(await rows(installUpdate)).toEqual([
    "Downloading",
    "Downloading 0%",
    "Downloading 45%",
    "Downloading 100%",
    "Installing, then restarting",
  ]);
});

test("the app restarts once the update is in place, and only then", async () => {
  const update = release([{ event: "Finished" }]);
  await rows(lookForUpdate);
  expect(restartApp).not.toHaveBeenCalled();
  await rows(installUpdate);
  expect(restartApp).toHaveBeenCalledOnce();
  expect(update.downloadAndInstall).toHaveBeenCalledBefore(vi.mocked(restartApp));
});

test("an install that fails says so and can be tried again", async () => {
  release([], new Error("Wrong signature"));
  const states: UpdateState[] = [];
  await installUpdate((state) => states.push(state));
  expect(restartApp).not.toHaveBeenCalled();
  expect(states.at(-1)).toEqual({ step: "available", version: NEWER, failed: true });

  // Offline: what was found before is still there to try again.
  fails();
  await installUpdate((state) => states.push(state));
  expect(states.at(-1)).toEqual({ step: "available", version: NEWER, failed: true });
});

test("an update taken back from GitHub is not installed", async () => {
  release();
  await rows(lookForUpdate);
  vi.mocked(check).mockResolvedValue(null);
  expect(await rows(installUpdate)).toEqual(["Downloading", "Check for updates"]);
});
