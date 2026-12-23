import { expect, test } from "vitest";
import { colorNewProjects, type ProjectColor } from "./identity";

const REPOS = ["o/a", "o/b", "o/c", "o/d", "o/e"];

test("new projects get a random color that no other project has, while there are some left", () => {
  for (const random of [() => 0, () => 0.5, () => 0.99]) {
    expect(new Set(Object.values(colorNewProjects(REPOS, {}, random))).size).toBe(5);
  }
  expect(colorNewProjects(["o/a"], {}, () => 0)).not.toEqual(colorNewProjects(["o/a"], {}, () => 0.99));
});

test("a project keeps its color when others arrive", () => {
  const colors = { "o/d": "grey", "o/a": "teal" } as const;
  expect(colorNewProjects(["o/a", "o/d"], colors)).toBe(colors);
  expect(colorNewProjects(REPOS, colors)).toMatchObject(colors);
});

test("a saved color that no longer exists is replaced", () => {
  const colors = colorNewProjects(["o/a"], { "o/a": "gold" as ProjectColor }, () => 0);
  expect(colors).toEqual({ "o/a": "indigo" });
});
