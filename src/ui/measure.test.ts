import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { DEFAULTS, type Settings } from "../state/settings";
import { measure, PANEL_MAX_HEIGHT, PANEL_MIN_HEIGHT } from "./measure";
import { keepsHeight, type View } from "./Panel";

const BAR = { offsetWidth: 101, offsetHeight: 28 };
const BORDER = 2;

/** An open dock that is measured again and again, as `App.tsx` does. Gives what the page and Rust are told. */
function dock(settings: Partial<Settings> = {}) {
  let last: number | null = null;
  return (offsetHeight: number, view: View = "work", change: Partial<Settings> = {}) => {
    const { panelHeight, css, layout } = measure(
      { bar: BAR, panel: { offsetWidth: 394, offsetHeight }, border: BORDER },
      { settings: { ...DEFAULTS, ...settings, ...change }, open: true, locked: keepsHeight(view), last },
    );
    last = panelHeight;
    return { surface: css["--panel-height"], locked: css["--locked-height"], rust: layout.panelHeight };
  };
}

const all = (height: number) => ({ surface: `${height}px`, locked: `${height}px`, rust: height + BORDER });

test.each([true, false])(
  "a project that collapses shrinks the panel back to its content, pinned: %s",
  (pinned) => {
    const see = dock({ pinned });
    expect(see(412)).toEqual(all(412));
    expect(see(758)).toEqual(all(758));
    expect(see(412)).toEqual(all(412));
    expect(see(300)).toEqual(all(300));
  },
);

test.each([true, false])(
  "Settings and Followed repos have the exact height of Main, pinned: %s",
  (pinned) => {
    const see = dock({ pinned });
    see(758);
    see(431);
    // What the locked panel measures does not matter, even in a window that is smaller for a moment.
    for (const measured of [431, 206, 758]) {
      expect(see(measured, "settings")).toEqual(all(431));
      expect(see(measured, "repos")).toEqual(all(431));
    }
    expect(see(431, "settings")).toEqual(all(431));
    expect(see(431)).toEqual(all(431));
  },
);

test("the pin changes nothing while Settings are open", () => {
  const see = dock();
  see(431);
  for (const pinned of [true, false, true]) expect(see(206, "settings", { pinned })).toEqual(all(431));
});

test("the page of a project has its own height, and Main gets its own back", () => {
  const see = dock();
  see(600);
  expect(see(240, { project: "o/a" })).toEqual(all(240));
  expect(see(600)).toEqual(all(600));
  expect(see(600, "settings")).toEqual(all(600));
});

test("the height stays between the header with one row and the tallest window", () => {
  expect(dock()(0)).toEqual(all(PANEL_MIN_HEIGHT - BORDER));
  expect(dock()(5000)).toEqual(all(PANEL_MAX_HEIGHT - BORDER));
  const rust = readFileSync("src-tauri/src/dock.rs", "utf8");
  expect(rust).toContain(`const PANEL_MAX_HEIGHT: f64 = ${PANEL_MAX_HEIGHT}.0;`);
});

test("Rust gets the sizes with the outline, and the bar has an even width", () => {
  const settings: Settings = { ...DEFAULTS, screen: 1, position: { anchor: "top", align: "left" } };
  const { css, layout } = measure(
    { bar: BAR, panel: { offsetWidth: 394, offsetHeight: 400 }, border: BORDER },
    { settings, open: false, locked: false, last: null },
  );
  expect(css["--bar-width"]).toBe("102px");
  expect(css["--bar-height"]).toBe("28px");
  expect(layout).toEqual({
    screen: 1,
    position: { anchor: "top", align: "left" },
    open: false,
    barWidth: 104,
    barHeight: 30,
    panelWidth: 396,
    panelHeight: 402,
  });
});
