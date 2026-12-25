import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { delay, useOpen } from "./useOpen";

const platform = vi.hoisted(() => ({ inApp: true }));
vi.mock("../platform", () => ({
  get inApp() {
    return platform.inApp;
  },
  onAppEvent: () => () => {},
}));

/** Says what the hook gives, in attributes. */
function Probe({ pinned }: { pinned: boolean }) {
  const { open, handlers } = useOpen(pinned, () => {});
  return createElement("i", { title: open ? "open" : "closed", lang: Object.keys(handlers).join(" ") });
}

function draw(inApp: boolean, pinned = false) {
  platform.inApp = inApp;
  return renderToStaticMarkup(createElement(Probe, { pinned }));
}

test("opens 60 ms after the pointer arrives, closes 220 ms after it leaves, and at once when pinned", () => {
  expect(delay(true, false)).toBe(60);
  expect(delay(false, false)).toBe(220);
  expect(delay(true, true)).toBe(0);
});

test("starts closed, or open when pinned", () => {
  expect(draw(true)).toContain('title="closed"');
  expect(draw(true, true)).toContain('title="open"');
});

test("the bar knows no press and no drag: Rust follows the pointer, or the mouse does in a browser", () => {
  expect(draw(true)).toContain('lang=""');
  expect(draw(false)).toContain('lang="onMouseEnter onMouseLeave"');
});
