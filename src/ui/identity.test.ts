import { expect, test } from "vitest";
import { projectHues } from "./identity";

test("four projects get four colors, whatever their order", () => {
  const hues = projectHues(["o/a", "o/b", "o/c", "o/d"]);
  expect(new Set(hues.values()).size).toBe(4);
  expect(projectHues(["o/d", "o/b", "o/a", "o/c"])).toEqual(hues);
});
