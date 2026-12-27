import { expect, test } from "vitest";
import { fitsLeft } from "./Tooltip";

test("a pill opens to the left until it would cross the left padding of the panel", () => {
  expect(fitsLeft(320, 175)).toBe(true);
  expect(fitsLeft(320, 298)).toBe(true);
  expect(fitsLeft(320, 299)).toBe(false);
});
