import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { PANEL_MAX_HEIGHT } from "./ui/measure";
import { QueuedIcon, ReviewIcon } from "./ui/StatusIcons";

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

test.each([
  ["review", ReviewIcon],
  ["queued", QueuedIcon],
] as const)("the %s icon has the color of its tasks, and stands out on the dock", (token, icon) => {
  const strokes = renderToStaticMarkup(createElement(icon)).match(/(?<= stroke="#)[^"]+/g);
  expect(strokes?.map((s) => s.toLowerCase())).toEqual([color(token)]);
  expect(contrast(token, "surface")).toBeGreaterThanOrEqual(3);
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
  const hover = /\.dock:not\(\[data-open\]\) \.capsule:hover \{([^}]*)\}/.exec(css)?.[1];
  expect(hover).toContain("border-color: var(--rim-hover);");
  const divider = /\.bar-divider \{([^}]*)\}/.exec(css)?.[1];
  expect(divider).toContain("background: var(--divider);");
  expect(divider).toContain("opacity: 0.7;");
});

test("the working bars breathe without getting dim, and needs input still pulses", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule("@keyframes breathe")).toContain("opacity: 0.8;");
  expect(rule("@keyframes wait")).toContain("opacity: 0.45;");
  expect(rule(".segment .status-breathe")).toContain("animation: breathe 800ms");
  expect(rule(".segment .status-pulse")).toContain("animation: wait 1.2s");
});

test("no rule changes the lines drawn in the marks, since CSS beats the attributes of an SVG", () => {
  expect(css).not.toMatch(/\.glyph \[[^{]*\{[^}]*stroke-width/);
});

test("the track is 12 px from both sides of its line, with or without a model line", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  // On the bottom edge. Without `grid-column: auto`, the left side would count from the column of the title.
  expect(rule(".track")).toContain("grid-column: auto;");
  expect(rule(".track")).toContain("inset: auto 12px 2px 12px;");
  // In the flow, the padding of the line does it.
  expect(rule(".item")).toContain("padding: 6px 12px 8px;");
  expect(rule(".item[data-under] .track")).toMatch(
    /inset: auto;\s+grid-column: 1 \/ -1;\s+width: 100%;\s+margin: 4px 0 0;/,
  );
});

test("the closed bar is as wide as its content", () => {
  // The rules of the capsule and of the asleep pill.
  const rules = [...css.matchAll(/^\.bar(?:\[data-state="asleep"\])? \{([^}]*)\}/gm)].map(([, rule]) => rule);
  expect(rules).toHaveLength(2);
  expect(rules[0]).toContain("width: max-content;");
  expect(rules[0]).toContain("padding: 0 12px;");
  for (const rule of rules) expect(rule).not.toContain("min-width");
});

test("the panel opens like a flyout: only opacity and transform move, in 150 ms, without a delay", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(css).toContain("--flyout: 150ms;");
  expect(css).toContain("--flyout-ease: cubic-bezier(0.2, 0, 0, 1);");
  // The last rule for the surface alone. The first one is shared with the capsule.
  const closed = css.split("\n}\n\n.surface {")[1]?.split("\n}")[0];
  expect(closed).toContain("opacity: 0;");
  expect(closed).toContain("transform: translateY(calc(6px * (2 * var(--up) - 1)));");
  expect(closed).toContain("transition: var(--flyout) var(--flyout-ease);");
  expect(closed).toContain("transition-property: opacity, transform;");
  expect(rule("[data-open] .surface")).toMatch(/opacity: 1;\s+transform: none;/);
  // The bar stays until the panel covers it.
  expect(rule("[data-open] .capsule")).toContain("transition: opacity 0s var(--flyout);");
  // Nothing animates the layout, except the drawers, below.
  for (const [, value] of css.matchAll(/transition(?:-property)?:([^;]*);/g)) {
    expect(value).not.toMatch(/\b(left|right|top|bottom|width|height)\b/);
  }
});

test("drawers slide open with their arrow, and are the only thing that animates the layout", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".drawer")).toMatch(
    /display: grid;\s+grid-template-rows: 0fr;\s+overflow: hidden;\s+opacity: 0;/,
  );
  expect(rule(".drawer")).toMatch(
    /transition:\s+grid-template-rows 200ms var\(--flyout-ease\),\s+opacity 160ms ease;/,
  );
  expect(rule(".drawer[data-open]")).toMatch(/grid-template-rows: 1fr;\s+opacity: 1;/);
  // Without it, a closed drawer would keep the height of its content.
  expect(rule(".drawer-inner")).toContain("min-height: 0;");
  // Halfway, the row is shorter than the drawer: cutting there would leave a gap under the tasks.
  expect(rule(".drawer-inner")).not.toContain("overflow");
  expect(rule(".counter svg")).toContain("transition: rotate 180ms var(--flyout-ease);");
  expect(rule('.counter[aria-expanded="true"] svg')).toContain("rotate: 180deg;");
  expect(css.match(/transition[^;]*grid-template/g)).toHaveLength(1);
});

test("an asleep project has the outline and the band of a busy one", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".project,\n.asleep-row")).toMatch(/border: 1px solid oklch\([^;]*var\(--hue\)\);/);
  expect(rule(".project-band")).toMatch(/background: oklch\([^;]*var\(--hue\)\);/);
  expect(rule(".project-name")).toMatch(/color: oklch\([^;]*var\(--hue\)\);/);
  expect(rule(".asleep-row .project-band")).not.toMatch(/background|color/);
  expect(css).not.toContain("asleep-dot");
  // The crayon shows anywhere on the card.
  expect(rule(":is(.project-band, .asleep-row):hover .crayon,\n.crayon:focus-visible")).toContain(
    "opacity: 1;",
  );
});

test("reduced motion stops every animation and transition, drawers and arrows included", () => {
  const reduced = css.split("@media (prefers-reduced-motion: reduce) {")[1];
  expect(reduced).toMatch(
    /^\s+\*,\s+::before,\s+::after \{\s+animation: none !important;\s+transition: none !important;/,
  );
});

test("the panel stops growing where the surface does, in any window, and its list scrolls", () => {
  const limit = css.split("\n.surface,\n.panel {")[1]?.split("\n}")[0];
  expect(limit).toContain(`max-height: calc(min(${PANEL_MAX_HEIGHT}px, 100vh - var(--gap)) - 2px);`);
  const list = css.split("\n.scroll {")[1]?.split("\n}")[0];
  expect(list).toContain("overflow-y: auto;");
  expect(list).toContain("scrollbar-width: thin;");
});

test("no page stretches the panel: settings end right under the version", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(css).not.toContain("locked");
  // Its only height is a limit, which it shares with the surface. The other rule is its own.
  const panel = [...css.matchAll(/^\.panel \{([^}]*)\}/gm)].map(([, body]) => body);
  expect(panel).toHaveLength(2);
  expect(panel.join("").match(/[\w-]*height:/g)).toEqual(["max-height:"]);
  expect(rule(".settings-dock,\n.scroll:has(> .settings-dock)")).toContain("padding-bottom: 0;");
  expect(rule(".setting-version")).not.toContain("margin");
  expect(rule(".settings-dock > .setting + .setting")).toContain("border-top: 1px solid var(--hairline);");
});
