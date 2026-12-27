import { expect, test } from "vitest";
import { PLACES } from "../domain/position";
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

test("sample data saved by an older version is dropped, so the installed app never shows it", () => {
  const settings = parseSettings('{"sample":true,"pinned":true}');
  expect(settings).toEqual({ ...DEFAULTS, pinned: true });
  expect(JSON.stringify(settings)).not.toContain("sample");
});

test("a saved position becomes one of the presets, and is saved again without its lock", () => {
  const read = (position: unknown) => parseSettings(JSON.stringify({ position, pinned: true }));
  const old = { anchor: "top", align: "right", x: 0.99, y: 0.02, locked: true };
  const topRight = { ...DEFAULTS, pinned: true, position: PLACES["top-right"] };
  expect(read(old)).toEqual(topRight);
  expect(read({ ...old, locked: false })).toEqual(topRight);
  expect(JSON.parse(JSON.stringify(read(old))).position).toEqual({ anchor: "top", align: "right" });

  const free = { anchor: "free", align: "free", x: 0.4, y: 0.3, locked: false };
  expect(read({ ...free, x: 0.2 }).position).toEqual(PLACES["top-left"]);
  // The center of the top edge is no longer a place.
  expect(read(free).position).toEqual(PLACES["bottom-right"]);
  expect(read({ ...free, y: 0.7 }).position).toEqual(PLACES["bottom-left"]);
  expect(read({ ...free, anchor: "bottom", align: "center" }).position).toEqual(PLACES["bottom-right"]);
  expect(read({ ...old, x: 7 }).position).toEqual(PLACES["bottom-right"]);
  for (const nothing of [null, undefined, "top"]) expect(read(nothing).position).toBeNull();
});
