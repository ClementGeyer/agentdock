import { expect, test } from "vitest";
import { buildProject } from "../domain/stage";
import { sampleData } from "./sample";
import { DEFAULTS, parseSettings } from "./settings";

test("the sample issue goes through every stage", () => {
  const start = Date.parse("2026-12-23T12:00:00Z");
  const seen = [2, 20, 45, 70].map((second) => {
    const now = start + second * 1000;
    const [live] = sampleData(now, start);
    if (!live) throw new Error("No sample");
    const item = buildProject(live, now).items.find((i) => i.number === 13);
    return item?.stage;
  });
  expect(seen).toEqual(["queued", "coding", "review", "merged"]);
});

test("damaged or older settings fall back to the defaults", () => {
  expect(parseSettings("{oops")).toEqual(DEFAULTS);
  expect(parseSettings(null)).toEqual(DEFAULTS);
  expect(parseSettings('{"side":"left"}')).toEqual({ ...DEFAULTS, side: "left" });
});
