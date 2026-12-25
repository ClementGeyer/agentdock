import { expect, test } from "vitest";
import { PLACES, type PlaceName } from "../domain/position";
import { previewPlacement } from "./usePlacement";

test.each<[PlaceName, boolean, number]>([
  ["bottom-right", true, 1],
  ["bottom-left", true, 0],
  ["top-right", false, 1],
  ["top-left", false, 0],
  ["top-center", false, 0.5],
])("in a browser, the dock opens as it would from the %s", (name, up, pivot) => {
  expect(previewPlacement(PLACES[name])).toEqual({ up, pivot, shown: true });
});

test("in a browser, the default is the bottom right", () => {
  expect(previewPlacement(null)).toEqual(previewPlacement(PLACES["bottom-right"]));
});
