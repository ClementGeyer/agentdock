// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import type { DockLayout } from "./platform";

const rust = vi.hoisted(() => ({
  layout: null as DockLayout | null,
  events: {} as Record<string, (payload: unknown) => void>,
  dev: false,
}));
vi.mock("./platform", () => ({
  inApp: false,
  setDockLayout: (layout: DockLayout) => {
    rust.layout = layout;
  },
  isDevBuild: async () => rust.dev,
  countScreens: async () => 1,
  openLink: () => {},
  onAppEvent: (name: string, handler: (payload: unknown) => void) => {
    rust.events[name] = handler;
    return () => {};
  },
}));
vi.mock("./state/useDock", async (original) => ({
  ...(await original<typeof import("./state/useDock")>()),
  useDock: () => DOCK,
}));

const DOCK = {
  projects: [],
  repos: [{ repo: "o/site", auto: true }],
  syncedAt: 0,
  error: null,
  viewer: null,
  sample: true,
  refresh: () => {},
};

/** happy-dom computes no layout: the height of the content of each page, by its title. */
const content: Record<string, number> = {};
let root: Root;
let page: HTMLElement;
let resized: () => void;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  Object.assign(content, { Main: 758, Settings: 324, "Followed repos": 600 });
  vi.useFakeTimers();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        resized = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) {
    return this.matches(".panel") ? (content[this.querySelector("h1")?.textContent ?? "Main"] ?? 0) : 28;
  });
  vi.spyOn(window, "getComputedStyle").mockReturnValue({ borderTopWidth: "1px" } as CSSStyleDeclaration);
  localStorage.clear();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  act(() => root.render(createElement(App)));
  pointer(true);
  wait(60);
});

afterEach(() => {
  act(() => root.unmount());
  page.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function find<T extends HTMLElement>(selector: string) {
  const found = page.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing for ${selector}`);
  return found;
}
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** What Rust says when the pointer enters or leaves the dock. */
const pointer = (inside: boolean) => act(() => rust.events["dock:pointer"]?.(inside));
const isOpen = () => find(".dock").hasAttribute("data-open");
/** Goes to another page, whose content has another height. */
const go = (selector: string) =>
  act(() => {
    find(selector).click();
    // After the page is drawn, like the browser.
    queueMicrotask(() => resized());
  });
const SETTINGS = '[aria-label="Settings"]';
const BACK = '[aria-label="Back"]';
/** The height of the surface, and the one Rust follows the pointer with. */
const heights = () => [find(".dock").style.getPropertyValue("--panel-height"), rust.layout?.panelHeight];

test("Settings and Followed repos have their own height, and Main gets its live one back", async () => {
  expect(heights()).toEqual(["758px", 760]);
  await go(SETTINGS);
  expect(heights()).toEqual(["324px", 326]);
  await go(".setting-link");
  expect(heights()).toEqual(["600px", 602]);
  await go(BACK);
  expect(heights()).toEqual(["324px", 326]);
  // A task was merged meanwhile.
  content.Main = 431;
  await go(BACK);
  expect(heights()).toEqual(["431px", 433]);
});

test("Settings shorter than Main leave the pointer outside, and wait a second for it", async () => {
  await go(SETTINGS);
  pointer(false);
  wait(900);
  expect(isOpen()).toBe(true);
  pointer(true);
  wait(5000);
  expect(isOpen()).toBe(true);
  // This time the pointer leaves by itself.
  pointer(false);
  wait(220);
  expect(isOpen()).toBe(false);
});

test("the dock stays open during a search, which makes the list shorter, until the field is left", async () => {
  await go(SETTINGS);
  await go(".setting-link");
  act(() => find(".search").focus());
  content["Followed repos"] = 200;
  act(() => resized());
  pointer(false);
  wait(5000);
  expect(isOpen()).toBe(true);
  act(() => find(".search").blur());
  wait(220);
  expect(isOpen()).toBe(false);
});

test("the dock stays open while a feedback is written, and keeps it when it closes", async () => {
  await go(SETTINGS);
  await go(".setting-link:nth-last-child(2)");
  expect(find("h1").textContent).toBe("Feedback");
  const field = find<HTMLTextAreaElement>("textarea");
  act(() => field.focus());
  pointer(false);
  wait(5000);
  expect(isOpen()).toBe(true);
  act(() => field.blur());
  wait(220);
  expect(isOpen()).toBe(false);
  expect(find("textarea")).toBe(field);
  await go(BACK);
  expect(find("h1").textContent).toBe("Settings");
});

test("the dock stays open while a key is typed", async () => {
  await go(SETTINGS);
  await go(".setting-key button");
  act(() => find(".setting-key input").focus());
  pointer(false);
  wait(5000);
  expect(isOpen()).toBe(true);
  act(() => find(".setting-key input").blur());
  wait(220);
  expect(isOpen()).toBe(false);
});

test("Escape closes the dock during a search, and the pointer opens it again", async () => {
  await go(SETTINGS);
  await go(".setting-link");
  act(() => find(".search").focus());
  pointer(false);
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
  expect(isOpen()).toBe(false);
  wait(5000);
  expect(isOpen()).toBe(false);
  pointer(true);
  wait(60);
  expect(isOpen()).toBe(true);
});

test("the dev build has its badge and its default corner, and leaves the place of the bar to Rust", async () => {
  const seen = () => [
    find(".dock").style.getPropertyValue("--pivot"),
    page.querySelector(".dev-badge")?.textContent,
  ];
  expect(seen()).toEqual(["1", undefined]);
  act(() => root.unmount());
  rust.dev = true;
  root = createRoot(page);
  await act(async () => root.render(createElement(App)));
  rust.dev = false;
  expect(seen()).toEqual(["0", "DEV"]);
  expect(rust.layout?.position).toBeNull();
  // A corner chosen by hand wins, and is the one Rust gets.
  await go(SETTINGS);
  await go('[value="top-right"]');
  expect(seen()).toEqual(["1", "DEV"]);
  expect(rust.layout?.position).toEqual({ anchor: "top", align: "right" });
});
