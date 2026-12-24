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
