import { expect, test } from "vitest";
import { PLACES } from "../domain/position";
import { buildProject, sortProjects } from "../domain/stage";
import { workLabel } from "../ui/words";
import { SAMPLE_VIEWER, sampleData } from "./sample";
import { DEFAULTS, parseSettings } from "./settings";

const START = Date.parse("2026-12-23T12:00:00Z");
const sampleAt = (second: number) => {
  const now = START + second * 1000;
  return sortProjects(sampleData(now, START).map((d) => buildProject(d, now, SAMPLE_VIEWER)));
};

test("the sample issue goes through every stage", () => {
  const seen = [2, 40, 60, 75, 82].map((second) =>
    sampleAt(second)
      .find((p) => p.name === "agentdock")
      ?.items.map((i) => i.stage),
  );
  expect(seen).toEqual([["coding"], ["review"], ["merged"], ["queued"], ["coding"]]);
});

test("the sample shows the lines of the approved mockups", () => {
  const projects = sampleAt(0);
  const lines = projects.flatMap((p) =>
    p.items.map((i) => [p.name, i.title, i.ref, workLabel(i, START), i.stuck, i.overlapWith ?? null]),
  );
  expect(lines).toEqual([
    [
      "agentdock",
      "Show who else edits the same file",
      "#114",
      "You · Claude Code · running unit tests",
      false,
      null,
    ],
    [
      "homeflix",
      "Player subtitles & Jellyfin sync",
      "main",
      "You · Claude Code · 12 commits · pushed 4m ago",
      false,
      null,
    ],
    ["studio-api", "Refactor playback queue worker", "main", "You · Claude Code · 6 commits", false, "Sarah"],
    [
      "studio-api",
      "Backfill monthly invoice export job",
      "#199",
      "Sarah · Devin · no progress for 2h",
      true,
      null,
    ],
    [
      "studio-api",
      "Add retry backoff to playback queue",
      "PR #208",
      "Sarah · Copilot · merge conflict",
      true,
      "you",
    ],
    ["studio-api", "Migrate auth tokens to Ed25519", "PR #204", "Tom · Cursor · in review", false, null],
    [
      "studio-api",
      "Add OpenTelemetry trace exporter",
      "PR #187",
      "Tom · Jules · draft for 6 days",
      true,
      null,
    ],
  ]);
  const asleep = projects.filter((p) => p.items.length === 0).map((p) => p.name);
  expect(asleep).toEqual(["agentdock-web", "freelance-hub", "greffon", "portfolio_2026"]);
  expect(projects.find((p) => p.name === "homeflix")?.handCommits).toMatchObject({
    person: { name: "You" },
    count: 2,
  });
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
