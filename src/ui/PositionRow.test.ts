import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { PLACES, type PlaceName } from "../domain/position";
import { parseSettings, type Settings } from "../state/settings";
import { PositionRow } from "./PositionRow";

type Position = Settings["position"];
type Update = (change: Partial<Settings>) => void;

const draw = (position: Position, dev = false) =>
  renderToStaticMarkup(createElement(PositionRow, { position, dev, update: () => {} }));
const NAMES: [PlaceName, string][] = [
  ["top-left", "Top left"],
  ["top-right", "Top right"],
  ["bottom-left", "Bottom left"],
  ["bottom-right", "Bottom right"],
];

/** The miniature screen and its corners, to click and type on without a browser. */
function screen(position: Position, update: Update, dev = false) {
  type Tree = ReactElement<{
    children: Tree[];
    value: string;
    onChange: () => void;
    onKeyDown: (e: unknown) => void;
  }>;
  const group = (PositionRow({ position, dev, update }) as Tree).props.children[1] as Tree;
  const focus = vi.fn();
  return {
    click: (name: PlaceName) => group.props.children.find((c) => c.props.value === name)?.props.onChange(),
    press: (key: string) => {
      const preventDefault = vi.fn();
      const querySelector = (selector: string) => ({ focus: () => focus(selector) });
      group.props.onKeyDown({ key, preventDefault, currentTarget: { querySelector } });
      return preventDefault.mock.calls.length > 0;
    },
    focus,
  };
}

test("the miniature screen offers exactly the four corners, each with its name", () => {
  const html = draw(null);
  expect(html).toContain('role="radiogroup" aria-label="Position"');
  const corners = [...html.matchAll(/<input type="radio"[^>]*aria-label="([^"]+)"[^>]*value="([^"]+)"/g)];
  expect(corners.map(([, label, value]) => [value, label])).toEqual(NAMES);
  expect(html.split("<input").length - 1).toBe(4);
  expect(html).not.toMatch(/center/i);
});

test.each(NAMES)("%s is the one marked when it is saved, and is said under the title", (name, label) => {
  const html = draw(PLACES[name]);
  const checked = (html.match(/<input[^>]*>/g) ?? []).filter((input) => input.includes('checked=""'));
  expect(checked).toHaveLength(1);
  expect(checked[0]).toContain(`value="${name}"`);
  expect(html).toContain(`Position<small>${label}</small>`);
});

test("nothing saved, or a saved top center, marks the bottom right", () => {
  const old = parseSettings('{"position":{"anchor":"top","align":"center"}}').position;
  for (const position of [null, old]) expect(draw(position)).toBe(draw(PLACES["bottom-right"]));
});

test("nothing saved marks the bottom left in the dev build, where a chosen corner still wins", () => {
  expect(draw(null, true)).toBe(draw(PLACES["bottom-left"]));
  for (const [name] of NAMES) expect(draw(PLACES[name], true)).toBe(draw(PLACES[name]));
  // The arrows start from the corner that is marked.
  const update = vi.fn<Update>();
  expect(screen(null, update, true).press("ArrowRight")).toBe(true);
  expect(update.mock.calls).toEqual([[{ position: PLACES["bottom-right"] }]]);
});

test("a click on a corner saves it", () => {
  for (const [name] of NAMES) {
    const update = vi.fn<Update>();
    screen(null, update).click(name);
    expect(update.mock.calls).toEqual([[{ position: PLACES[name] }]]);
    expect(parseSettings(JSON.stringify(update.mock.calls[0]?.[0])).position).toEqual(PLACES[name]);
  }
});

test("the arrows save the corner on their side and take the keyboard there", () => {
  const update = vi.fn<Update>();
  const { press, focus } = screen(PLACES["bottom-right"], update);
  expect(press("ArrowUp")).toBe(true);
  expect(update.mock.calls).toEqual([[{ position: PLACES["top-right"] }]]);
  expect(focus.mock.calls).toEqual([['[value="top-right"]']]);
  // Already at the right edge: the browser must not go to the next radio either.
  expect(press("ArrowRight")).toBe(true);
  // Tab still leaves the group.
  expect(press("Tab")).toBe(false);
  expect(update).toHaveBeenCalledTimes(1);
});
