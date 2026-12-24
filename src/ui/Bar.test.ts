import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { MarkKind, Tally } from "../domain/tally";
import { Bar } from "./Bar";
import { AsleepIcon, DoneIcon, NeedsInputIcon, WorkingIcon } from "./StatusIcons";

const draw = (
  counts: Partial<Record<MarkKind, number>>,
  more: { asleep?: number; offline?: boolean } = {},
) => {
  const marks = Object.entries(counts).map(([kind, count]) => ({ kind, count }) as Tally);
  return renderToStaticMarkup(createElement(Bar, { marks, asleep: 0, offline: false, open: false, ...more }));
};
const svg = (icon: typeof DoneIcon, size?: number) => renderToStaticMarkup(createElement(icon, { size }));
const count = (html: string, part: string) => html.split(part).length - 1;

test("the capsule shows needs input, working and done, in this order, with a divider between them", () => {
  const html = draw({ broken: 1, answer: 1, coding: 2, review: 1, done: 4 });
  expect(html).toContain('data-state="active"');
  const places = [NeedsInputIcon, WorkingIcon, DoneIcon].map((icon) => html.indexOf(svg(icon)));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(html.match(/(?<=<span aria-hidden="true">)\d+/g)).toEqual(["2", "3", "4"]);
  expect(count(html, "bar-divider")).toBe(2);
});

test("a state without a count has no segment and no divider", () => {
  const html = draw({ done: 1 });
  expect(count(html, "<svg")).toBe(1);
  expect(html).toContain(svg(DoneIcon));
  expect(html).not.toContain("bar-divider");
});

test("each segment keeps its words for screen readers, until the panel says them", () => {
  const html = draw({ broken: 1, answer: 2 });
  expect(html).toContain("1 task failed, 2 tasks need you");
  expect(html).toContain('<div class="bar" aria-hidden="false"');
  const open = createElement(Bar, { marks: [], asleep: 1, offline: false, open: true });
  expect(renderToStaticMarkup(open)).toContain('aria-hidden="true" data-state="asleep"');
});

test("a queue alone counts as working, but nothing moves", () => {
  expect(draw({ queued: 3 })).toContain('data-waiting="true"');
  expect(draw({ queued: 3 })).toContain(svg(WorkingIcon));
  expect(draw({ coding: 1 })).not.toContain("data-waiting");
});

test("the pill counts the projects that are asleep, and never says idle", () => {
  const html = draw({}, { asleep: 3 });
  expect(html).toContain('data-state="asleep"');
  expect(html).toContain(`${svg(AsleepIcon, 14)}3 asleep`);
  expect(draw({})).toContain("All asleep");
  expect(html).not.toMatch(/idle/i);
});

test("offline is never asleep", () => {
  const html = draw({}, { asleep: 3, offline: true });
  expect(html).toContain('data-state="active"');
  expect(html).toContain("bar-offline");
  expect(html).not.toContain("asleep");
  expect(count(draw({ coding: 1 }, { offline: true }), "bar-divider")).toBe(1);
});
