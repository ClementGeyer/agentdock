import { expect, test } from "vitest";
import { milliseconds } from "./usePlacement";

test("reads a CSS time as written in the styles and as shortened by the build", () => {
  expect(milliseconds("260ms")).toBe(260);
  expect(milliseconds(".26s")).toBe(260);
  expect(milliseconds(" 260ms ")).toBe(260);
  expect(milliseconds("1s")).toBe(1000);
});
