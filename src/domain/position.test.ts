import { expect, test } from "vitest";
import { PLACES, type PlaceName, parsePosition, placeName } from "./position";

const NAMES = Object.keys(PLACES) as PlaceName[];

test("a preset comes back as it was, with or without the old lock and fractions", () => {
  expect(NAMES).toHaveLength(5);
  for (const name of NAMES) {
    const place = PLACES[name];
    expect(parsePosition(place)).toEqual(place);
    for (const locked of [true, false, "yes"]) {
      expect(parsePosition({ ...place, x: 1, y: 0, locked })).toEqual(place);
    }
  }
});

// The same table as in `dock.rs`.
test.each<[string, string, number, number, PlaceName]>([
  // Its fractions do not matter when no side is free.
  ["bottom", "right", 0.1, 0.1, "bottom-right"],
  ["bottom", "left", 0.9, 0.1, "bottom-left"],
  ["top", "right", 0.1, 0.9, "top-right"],
  ["top", "left", 0.9, 0.9, "top-left"],
  ["top", "center", 0.1, 0.9, "top-center"],
  ["bottom", "center", 0.1, 0.1, "bottom-right"],
  // Free along the bottom or the top edge.
  ["bottom", "free", 0.49, 1, "bottom-left"],
  ["bottom", "free", 0.5, 1, "bottom-right"],
  ["top", "free", 0.24, 0, "top-left"],
  ["top", "free", 0.25, 0, "top-center"],
  ["top", "free", 0.75, 0, "top-center"],
  ["top", "free", 0.76, 0, "top-right"],
  // Free along the left or the right edge, or down the center.
  ["free", "left", 0, 0.49, "top-left"],
  ["free", "left", 0, 0.5, "bottom-left"],
  ["free", "right", 1, 0.49, "top-right"],
  ["free", "right", 1, 0.5, "bottom-right"],
  ["free", "center", 0.5, 0.49, "top-center"],
  ["free", "center", 0.5, 0.5, "bottom-right"],
  // Free both ways.
  ["free", "free", 0.24, 0.49, "top-left"],
  ["free", "free", 0.25, 0.49, "top-center"],
  ["free", "free", 0.75, 0, "top-center"],
  ["free", "free", 0.76, 0.49, "top-right"],
  ["free", "free", 0.49, 0.5, "bottom-left"],
  ["free", "free", 0.5, 1, "bottom-right"],
])("from the draggable version, %s and %s at %d, %d becomes %s", (anchor, align, x, y, name) => {
  for (const locked of [true, false]) {
    expect(parsePosition({ anchor, align, x, y, locked })).toEqual(PLACES[name]);
  }
});

test("nothing saved is the default place", () => {
  for (const nothing of [null, undefined, 7, "top"]) expect(parsePosition(nothing)).toBeNull();
  expect(placeName(null)).toBe("bottom-right");
});

test("a position that makes no sense becomes the bottom right", () => {
  const saved = { anchor: "top", align: "left", x: 0.1, y: 0.3, locked: true };
  expect(parsePosition(saved)).toEqual(PLACES["top-left"]);
  const wrong = [
    { x: 1.1 },
    { x: null },
    { x: Number.NaN },
    { y: -0.1 },
    { y: "0.3" },
    { anchor: "middle" },
    { anchor: null },
    { align: "up" },
    { align: 1 },
    // A free side is nowhere without its fraction.
    { anchor: "free", y: undefined },
    { align: "free", x: undefined },
  ];
  for (const change of wrong) {
    expect(parsePosition({ ...saved, ...change }), JSON.stringify(change)).toEqual(PLACES["bottom-right"]);
  }
  for (const empty of [{}, [], { locked: true }])
    expect(parsePosition(empty)).toEqual(PLACES["bottom-right"]);
});

test("the settings know the name of every place", () => {
  expect(NAMES.map((name) => placeName(PLACES[name]))).toEqual(NAMES);
});
