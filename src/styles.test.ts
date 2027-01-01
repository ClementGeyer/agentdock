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

/** How bright a token is, from 0 to 1. */
function light(token: string) {
  const hex = color(token);
  const [r = 0, g = 0, blue = 0] = [0, 2, 4]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
}

/** The same for an oklch color: the Y of its XYZ. */
function lightOklch(lightness: number, chroma: number, hue: number) {
  const a = chroma * Math.cos((hue * Math.PI) / 180);
  const b = chroma * Math.sin((hue * Math.PI) / 180);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return -0.0405801784 * l + 1.1122568696 * m - 0.0716766787 * s;
}

/** Contrast between two brightnesses, as WCAG counts it. */
const ratio = (x: number, y: number) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
const contrast = (a: string, b: string) => ratio(light(a), light(b));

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

test("the working bars breathe without getting dim, and not when every task is stuck", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule("@keyframes breathe")).toContain("opacity: 0.8;");
  expect(rule("@keyframes wait")).toContain("opacity: 0.45;");
  expect(rule(".segment:not([data-still]) .status-breathe")).toContain("animation: breathe 800ms");
  expect(css.match(/status-breathe/g)).toHaveLength(1);
});

test("no rule changes the lines drawn in the marks, since CSS beats the attributes of an SVG", () => {
  expect(css).not.toMatch(/\.glyph \[[^{]*\{[^}]*stroke-width/);
});

test("a stuck task has the usual mark at 0.42, grey instead of amber while nothing is coded", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".glyph-dim")).toContain("opacity: 0.42;");
  expect(rule('.item[data-stage="coding"] > .glyph-dim')).toContain("color: var(--faint);");
  expect(color("faint")).toBe("8a909c");
});

test("every line has the same two rows: the title shrinks, never where the work is", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(":is(.item-title, .row2-work)")).toMatch(
    /min-width: 0;\s+white-space: nowrap;\s+overflow: hidden;\s+text-overflow: ellipsis;/,
  );
  expect(rule(".item-right")).toMatch(/flex: none;\s+font: [^;]*var\(--mono\);/);
  expect(rule(".row2")).toContain("color: var(--muted);");
  // Who else edits the same file stays when the row is too long.
  expect(rule(".row2-overlap")).toMatch(/flex: none;\s+max-width: 60%;\s+white-space: pre;/);
});

test("nothing is red, and no line has a track", () => {
  expect(css).not.toMatch(/attention|#ff7a70|#f87171|\.track|@keyframes run/i);
});

test("the band opens the page of its project without looking like a button", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".band-open")).toMatch(/position: absolute;\s+inset: 0;/);
  expect(rule(".band-open")).not.toMatch(/background|border(-color)?:/);
  expect(css).not.toContain(".band-open:hover");
  // Its chevron is there for the pointer and for the keyboard, in the margin of the time, so that nothing moves.
  expect(rule(".band-open svg")).toMatch(/width: 12px;[^}]*opacity: 0;/);
  expect(rule(".project-band:hover .band-open svg,\n.band-open:focus-visible svg")).toContain("opacity: 1;");
  // The name and the crayon keep their own clicks.
  expect(rule(":is(.project-name, .crayon)")).toMatch(/position: relative;\s+z-index: 1;/);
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

test("the band of an asleep project is its whole card, round at all four corners like it", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".project,\n.asleep-row")).toContain("border-radius: 10px;");
  expect(rule(".project-band")).toContain("border-radius: 9px 9px 0 0;");
  expect(rule(".asleep-row .project-band")).toContain("border-radius: 9px;");
  expect(rule(".asleep-row")).not.toContain("padding");
});

test("on the band, only the name gets shorter, and the crayon keeps its place next to it while hidden", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  // A name that grows would push the crayon away from its words.
  expect(rule(".project-name")).toMatch(
    /flex: 0 1 auto;\s+min-width: 0;\s+overflow: hidden;\s+text-overflow: ellipsis;/,
  );
  expect(rule(".done-today")).toContain("flex: none;");
  expect(rule(".done-today")).toContain("white-space: nowrap;");
  expect(rule(".crayon")).toMatch(/flex: none;[^}]*width: 24px;[^}]*opacity: 0;/);
  expect(rule(".crayon")).not.toMatch(/display: none|visibility/);
});

test("the time ends the band, as far from its right edge as the name is from the left one", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  expect(rule(".done-today")).toContain("margin-inline-start: auto;");
  const right = /padding-inline: \w+ (\w+);/.exec(rule(".done-today") ?? "")?.[1];
  const left = /padding: \w+ \w+ \w+ (\w+);/.exec(rule(".project-name") ?? "")?.[1];
  expect(right).toBe("12px");
  expect(left).toBe(right);
});

test("the time on the band can be read on every project color", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  const token = /color: var\(--(\w+)\);/.exec(rule(".done-today") ?? "")?.[1] ?? "";
  const [, lightness, chroma] =
    /background: oklch\(([\d.]+) calc\(([\d.]+) \* var\(--chroma, 1\)\) var\(--hue\)\);/.exec(
      rule(".project-band") ?? "",
    ) ?? [];
  const colors = [...css.matchAll(/\[data-color="(\w+)"\] \{\s+--hue: (\d+);(?:\s+--chroma: ([\d.]+);)?/g)];
  expect(colors).toHaveLength(6);
  for (const [, name, hue, factor = 1] of colors) {
    const band = lightOklch(Number(lightness), Number(chroma) * Number(factor), Number(hue));
    expect(ratio(light(token), band), name).toBeGreaterThanOrEqual(4.5);
  }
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

test("the line of the commits by hand is sunken and quiet, and its time is never cut", () => {
  const rule = (selector: string) => css.split(`\n${selector} {`)[1]?.split("\n}")[0];
  const footer = rule(".quiet-footer");
  expect(footer).toContain("background: var(--sunken);");
  expect(footer).toContain("border-top: 1px solid var(--line-dim);");
  expect(footer).toContain("font-size: 11.5px;");
  expect(footer).toContain("color: var(--faint);");
  expect(rule(".quiet-footer span:first-child")).toMatch(/min-width: 0;[^}]*text-overflow: ellipsis;/);
  expect(rule(".quiet-footer span:last-child")).toMatch(/flex: none;\s+font: [^;]*var\(--mono\);/);
  // Only the last line of the block has round corners, the tray of finished work included.
  expect(css).toContain("\n.project > :is(.item, .drawer, .finished, .quiet-footer):last-child,\n");
  expect(rule(".finished")).not.toContain("border-radius");
});

test("the name of a branch never takes the place of the title", () => {
  const rule = css.split("\n.item-right {")[1]?.split("\n}")[0];
  expect(rule).toMatch(/max-width: 50%;[^}]*text-overflow: ellipsis;/);
});
