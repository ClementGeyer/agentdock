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
  expect(parseSettings("null")).toEqual(DEFAULTS);
});

test("the side of the screen from older versions is dropped", () => {
  const settings = parseSettings('{"side":"left","pinned":true}');
  expect(settings).toEqual({ ...DEFAULTS, pinned: true });
  expect(JSON.stringify(settings)).not.toContain("side");
});

test("a saved position is kept with its lock, or becomes the default place", () => {
  const position = { anchor: "top", align: "right", x: 0.99, y: 0.02, locked: true };
  expect(parseSettings(JSON.stringify({ position })).position).toEqual(position);
  const { locked: _locked, ...unlocked } = position;
  expect(parseSettings(JSON.stringify({ position: unlocked })).position?.locked).toBe(false);
  const wrong = { ...position, x: 7 };
  expect(parseSettings(JSON.stringify({ position: wrong })).position).toEqual({
    anchor: "bottom",
    align: "right",
    x: 1,
    y: 1,
    locked: true,
  });
});
