import { expect, test } from "vitest";
import { type ProjectColor, projectColors } from "./identity";

const REPOS = ["o/a", "o/b", "o/c", "o/d", "o/e"];

test("five projects get five colors, whatever their order", () => {
  const colors = projectColors(REPOS);
  expect(new Set(colors.values()).size).toBe(5);
  for (const [repo, color] of projectColors([...REPOS].reverse())) expect(colors.get(repo)).toBe(color);
});

test("a chosen color wins, and the automatic ones avoid it", () => {
  const colors = projectColors(REPOS.slice(0, 4), { "o/d": "teal" });
  expect(colors.get("o/d")).toBe("teal");
  expect(new Set(colors.values()).size).toBe(4);
});

test("an unknown saved color becomes automatic", () => {
  const colors = projectColors(["o/a"], { "o/a": "gold" as ProjectColor });
  expect(colors).toEqual(projectColors(["o/a"]));
});
