import { expect, test } from "vitest";
import { PLACES, type PlaceName } from "../domain/position";
import { previewPlacement } from "./usePlacement";

test.each<[PlaceName, boolean, number]>([
  ["bottom-right", true, 1],
  ["bottom-left", true, 0],
  ["top-right", false, 1],
  ["top-left", false, 0],
])("in a browser, the dock opens as it would from the %s", (name, up, pivot) => {
  for (const dev of [false, true]) {
    expect(previewPlacement(PLACES[name], dev)).toEqual({ up, pivot, shown: true });
  }
});

test("in a browser, the default is the one of the build", () => {
  expect(previewPlacement(null, false)).toEqual(previewPlacement(PLACES["bottom-right"], false));
  expect(previewPlacement(null, true)).toEqual(previewPlacement(PLACES["bottom-left"], true));
});
