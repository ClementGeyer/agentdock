// @vitest-environment happy-dom
import { check } from "@tauri-apps/plugin-updater";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { version } from "../../package.json";
import type { UpdateState } from "../domain/update";
import { DEFAULTS } from "../state/settings";
import { useUpdater } from "../state/useUpdater";
import { SettingsView } from "./SettingsView";
import { VersionRow } from "./VersionRow";

vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn() }));

/** The last row of the settings. */
const row = (state: UpdateState) => {
  const html = renderToStaticMarkup(
    createElement(SettingsView, {
      settings: DEFAULTS,
      dev: false,
      followed: 0,
      grokBuild: { hasKey: false, problem: null, save: async () => null },
      updater: { version: "1.0.0", state, check: () => {}, install: () => {} },
      update: () => {},
      onRepos: () => {},
      onFeedback: () => {},
    }),
  );
  const start = html.indexOf('<div class="setting setting-version">');
  expect(start).toBeGreaterThan(html.indexOf("Followed repos"));
  return html.slice(start).replace(/<\/div><\/div>$/, "</div>");
};

test("in a browser or on sample data, the settings end with the version alone", () => {
  expect(row({ step: "off" })).toBe('<div class="setting setting-version"><span>Version 1.0.0</span></div>');
});

test("the version comes with a button when there is something to do, else with words", () => {
  const button = (label: string) => `<button type="button" class="button">${label}</button></div>`;
  const words = (text: string) => `<span>Version 1.0.0</span><span role="status">${text}</span></div>`;
  expect(row({ step: "unknown" })).toContain(`<span>Version 1.0.0</span>${button("Check for updates")}`);
  expect(row({ step: "available", version: "1.1.0" })).toContain(
    `<span>Version 1.0.0<small>agentdock restarts by itself</small></span>${button("Update to 1.1.0")}`,
  );
  expect(row({ step: "available", version: "1.1.0", failed: true })).toContain(
    `<small>The update did not install</small></span>${button("Update to 1.1.0")}`,
  );
  expect(row({ step: "checking" })).toContain(words("Checking for updates"));
  // Nobody asked: the settings never open on "Up to date".
  expect(row({ step: "current" })).toContain(`<span>Version 1.0.0</span>${button("Check for updates")}`);
  expect(row({ step: "downloading", percent: 45 })).toContain(words("Downloading 45%"));
  expect(row({ step: "installing" })).toContain(words("Installing, then restarting"));
});

const HOUR = 60 * 60_000;
const NEWER = "999.0.0";
let root: Root;
let page: HTMLElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.useFakeTimers();
  localStorage.clear();
  vi.mocked(check).mockReset();
  page = document.createElement("div");
  root = createRoot(page);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

/** The updater outlives the settings, like in the app. */
function Dock({ settings }: { settings: boolean }) {
  const updater = useUpdater(true);
  return settings ? createElement(VersionRow, { updater }) : null;
}
const show = (settings: boolean) => act(async () => root.render(createElement(Dock, { settings })));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const click = () => act(async () => page.querySelector("button")?.click());
/** What GitHub answered an hour ago: the next check in the background is due in five. */
const remember = (latest: string | null) =>
  localStorage.setItem("agentdock:update", JSON.stringify({ at: Date.now() - HOUR, latest }));

type Update = Awaited<ReturnType<typeof check>>;
const update = { version: NEWER, close: async () => {} } as Update;
/** The next check waits until it is told what GitHub answers. */
const nextCheck = () => {
  let resolve: (found: Update) => void;
  let reject: (error: string) => void;
  vi.mocked(check).mockReturnValueOnce(
    new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    }),
  );
  return {
    answer: (found: Update) => act(async () => resolve(found)),
    fail: () => act(async () => reject("Could not fetch a valid release JSON")),
  };
};

/** The words of the row, or its button in brackets. Never both. */
const says = () => {
  const words = page.querySelector('[role="status"]')?.textContent;
  const button = page.querySelector("button")?.textContent;
  expect([words, button].filter(Boolean)).toHaveLength(1);
  return words ?? `[${button}]`;
};

test("a check by hand says up to date for six seconds, then can be asked again", async () => {
  remember(version);
  await show(true);
  expect(says()).toBe("[Check for updates]");
  expect(check).not.toHaveBeenCalled();

  for (const times of [1, 2]) {
    const { answer } = nextCheck();
    await click();
    expect(check).toHaveBeenCalledTimes(times);
    expect(says()).toBe("Checking for updates");
    // However long GitHub takes, the six seconds start with its answer.
    await wait(20_000);
    expect(says()).toBe("Checking for updates");
    await answer(null);
    expect(says()).toBe(`Up to date (v${version})`);
    await wait(5_999);
    expect(says()).toBe(`Up to date (v${version})`);
    await wait(1);
    expect(says()).toBe("[Check for updates]");
  }
});

test("leaving the settings forgets up to date, and its timer", async () => {
  remember(version);
  await show(true);
  const idle = vi.getTimerCount();
  const { answer } = nextCheck();
  await click();
  await answer(null);
  expect(says()).toBe(`Up to date (v${version})`);
  expect(vi.getTimerCount()).toBe(idle + 1);

  await wait(1_000);
  await show(false);
  expect(vi.getTimerCount()).toBe(idle);
  await show(true);
  expect(says()).toBe("[Check for updates]");
});

test("an answer that comes after leaving the settings is not told later", async () => {
  remember(version);
  await show(true);
  const { answer } = nextCheck();
  await click();
  await show(false);
  await answer(null);
  await show(true);
  expect(says()).toBe("[Check for updates]");
});

test("a check in the background never says up to date", async () => {
  // Never checked: due at the start of the app.
  const first = nextCheck();
  await show(true);
  expect(says()).toBe("Checking for updates");
  await first.answer(null);
  expect(says()).toBe("[Check for updates]");

  const second = nextCheck();
  await wait(6 * HOUR);
  expect(check).toHaveBeenCalledTimes(2);
  expect(says()).toBe("Checking for updates");
  await second.answer(null);
  expect(says()).toBe("[Check for updates]");
});

test("a check by hand that fails brings the button back, and leaves nothing for the next one", async () => {
  remember(version);
  await show(true);
  const byHand = nextCheck();
  await click();
  await byHand.fail();
  expect(says()).toBe("[Check for updates]");

  const background = nextCheck();
  await wait(6 * HOUR);
  expect(check).toHaveBeenCalledTimes(2);
  await background.answer(null);
  expect(says()).toBe("[Check for updates]");
});

test("a check by hand offers the update it finds, and one taken back is not up to date for good", async () => {
  remember(version);
  await show(true);
  const { answer } = nextCheck();
  await click();
  await answer(update);
  expect(says()).toBe(`[Update to ${NEWER}]`);
  await wait(6_000);
  expect(says()).toBe(`[Update to ${NEWER}]`);

  const again = nextCheck();
  await click();
  expect(says()).toBe("Downloading");
  await again.answer(null);
  expect(says()).toBe("[Check for updates]");
});

test("the timer goes when the state changes, or with the page", async () => {
  const draw = (state: UpdateState) =>
    root.render(
      createElement(VersionRow, {
        // Like the real one, it is checking before the click is over.
        updater: { version, state, check: () => draw({ step: "checking" }), install: () => {} },
      }),
    );
  for (const leave of [() => draw({ step: "checking" }), () => root.unmount()]) {
    act(() => draw({ step: "unknown" }));
    await click();
    expect(says()).toBe("Checking for updates");
    act(() => draw({ step: "current" }));
    expect(says()).toBe(`Up to date (v${version})`);
    expect(vi.getTimerCount()).toBe(1);
    act(leave);
    expect(vi.getTimerCount()).toBe(0);
  }
});
