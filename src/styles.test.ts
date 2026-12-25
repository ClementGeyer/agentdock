import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const css = readFileSync("src/styles.css", "utf8");
const color = (token: string) => {
  const hex = new RegExp(`--${token}: #([0-9a-f]{6});`).exec(css)?.[1];
  if (!hex) throw new Error(`No color for --${token}`);
  return hex;
};

/** Contrast between two colors, as WCAG counts it. */
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r = 0, g = 0, blue = 0] = [0, 2, 4]
      .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue + 0.05;
  };
  const [x, y] = [light(color(a)), light(color(b))];
  return Math.max(x, y) / Math.min(x, y);
}

const SURFACES = ["surface", "block", "sunken", "raised", "pill"];

test.each(SURFACES)("words and controls stand out on --%s", (surface) => {
  for (const words of ["text", "muted", "faint"]) {
    expect(contrast(words, surface), words).toBeGreaterThanOrEqual(4.5);
  }
  for (const edge of ["control-line", "focus"]) {
    expect(contrast(edge, surface), edge).toBeGreaterThanOrEqual(3);
  }
});

test("the list has no padding above it, which would hold the sticky project names too low", () => {
  const list = /\.scroll \{([^}]*)\}/.exec(css)?.[1];
  expect(list).toContain("padding-bottom: 8px;");
  expect(list).not.toMatch(/padding(-top|-block)?:/);
});

test("the outlines are bright silver", () => {
  const tokens = ["rim", "rim-dim", "control-line", "line", "focus", "divider", "silver"];
  expect(tokens.map(color)).toEqual(["6e7785", "4c5361", "a6aebc", "3a3f4a", "e6ebf2", "6e7785", "c8cdd6"]);
  expect(color("rim-hover")).toBe("848d9c");
  const hover = /\.dock:not\(\[data-open\]\) \.surface:hover \{([^}]*)\}/.exec(css)?.[1];
  expect(hover).toContain("border-color: var(--rim-hover);");
  const divider = /\.bar-divider \{([^}]*)\}/.exec(css)?.[1];
  expect(divider).toContain("background: var(--divider);");
  expect(divider).toContain("opacity: 0.7;");
});

test("the working bars breathe without getting dim, and needs input still pulses", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule("@keyframes breathe")).toContain("opacity: 0.8;");
  expect(rule("@keyframes wait")).toContain("opacity: 0.45;");
  expect(rule(".segment:not([data-waiting]) .status-breathe")).toContain("animation: breathe 800ms");
  expect(rule(".segment .status-pulse")).toContain("animation: wait 1.2s");
});

test("no rule changes the lines drawn in the marks, since CSS beats the attributes of an SVG", () => {
  expect(css).not.toMatch(/\.glyph \[[^{]*\{[^}]*stroke-width/);
});

test("the closed bar is as wide as its content", () => {
  // The rules of the capsule and of the asleep pill.
  const rules = [...css.matchAll(/^\.bar(?:\[data-state="asleep"\])? \{([^}]*)\}/gm)].map(([, rule]) => rule);
  expect(rules).toHaveLength(2);
  expect(rules[0]).toContain("width: max-content;");
  expect(rules[0]).toContain("padding: 0 12px;");
  for (const rule of rules) expect(rule).not.toContain("min-width");
});

test("settings keep the height of the work view and scroll inside it, with the version at the bottom", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".panel[data-locked]")).toContain("height: var(--locked-height);");
  expect(css).toMatch(/\.panel \{[^}]*max-height: calc\(100vh/);
  expect(rule(".scroll")).toContain("overflow-y: auto;");
  expect(rule(".settings-dock")).toContain("flex: 1 0 auto;");
  expect(rule(".setting-version")).toContain("margin-top: auto;");
  expect(rule(".settings-dock > .setting + .setting")).toContain("border-top: 1px solid var(--hairline);");
});
