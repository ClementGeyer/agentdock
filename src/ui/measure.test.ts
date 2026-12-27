import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { DEFAULTS, type Settings } from "../state/settings";
import { measure, PANEL_MAX_HEIGHT, PANEL_MIN_HEIGHT } from "./measure";

const BAR = { offsetWidth: 101, offsetHeight: 28 };
const BORDER = 2;

/** What the page and Rust are told about an open panel with this content. */
function see(offsetHeight: number, pinned = false) {
  const { css, layout } = measure(
    { bar: BAR, panel: { offsetWidth: 394, offsetHeight }, border: BORDER },
    { settings: { ...DEFAULTS, pinned }, open: true },
  );
  return { surface: css["--panel-height"], rust: layout.panelHeight };
}

const all = (height: number) => ({ surface: `${height}px`, rust: height + BORDER });

test.each([true, false])(
  "the panel has the height of the page it shows, whatever came before it, pinned: %s",
  (pinned) => {
    // Main with an open drawer, Settings, a long list of repos, Settings, then Main without the drawer.
    for (const height of [758, 324, 700, 324, 412]) expect(see(height, pinned)).toEqual(all(height));
  },
);

test("the height stays between the header with one row and the tallest window", () => {
  expect(see(0)).toEqual(all(PANEL_MIN_HEIGHT - BORDER));
  expect(see(5000)).toEqual(all(PANEL_MAX_HEIGHT - BORDER));
  const rust = readFileSync("src-tauri/src/dock.rs", "utf8");
  expect(rust).toContain(`const PANEL_MAX_HEIGHT: f64 = ${PANEL_MAX_HEIGHT}.0;`);
});

test("Rust gets the sizes with the outline, and the bar has an even width", () => {
  const settings: Settings = { ...DEFAULTS, screen: 1, position: { anchor: "top", align: "left" } };
  const { css, layout } = measure(
    { bar: BAR, panel: { offsetWidth: 394, offsetHeight: 400 }, border: BORDER },
    { settings, open: false },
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
