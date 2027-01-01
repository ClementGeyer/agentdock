import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { MarkKind, Tally } from "../domain/tally";
import { Bar } from "./Bar";
import { AsleepIcon, DoneIcon, QueuedIcon, ReviewIcon, WorkingIcon } from "./StatusIcons";

const draw = (
  counts: Partial<Record<MarkKind, number>>,
  more: { asleep?: number; offline?: boolean } = {},
) => {
  const marks = Object.entries(counts).map(([kind, count]) => ({ kind, count, still: false }) as Tally);
  return renderToStaticMarkup(createElement(Bar, { marks, asleep: 0, offline: false, open: false, ...more }));
};
const svg = (icon: typeof DoneIcon, size?: number) => renderToStaticMarkup(createElement(icon, { size }));
const count = (html: string, part: string) => html.split(part).length - 1;

test("the capsule shows coding, review and done, in this order, with a divider between them", () => {
  const html = draw({ coding: 2, review: 1, done: 4 });
  expect(html).toContain('data-state="active"');
  const icons = [WorkingIcon, ReviewIcon, DoneIcon];
  const places = icons.map((icon) => html.indexOf(svg(icon)));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(html.match(/(?<=<span aria-hidden="true">)\d+/g)).toEqual(["2", "1", "4"]);
  expect(count(html, "bar-divider")).toBe(2);
});

test("review has its own blue count, next to coding or without it", () => {
  const mixed = draw({ coding: 2, review: 1, done: 4 });
  expect(mixed).toContain(`${svg(WorkingIcon)}<span aria-hidden="true">2</span>`);
  expect(mixed).toContain(`${svg(ReviewIcon)}<span aria-hidden="true">1</span>`);
  expect(mixed).toContain(`${svg(DoneIcon)}<span aria-hidden="true">4</span>`);
  expect(mixed).toContain('<span class="sr-only">1 task in review</span>');

  const alone = draw({ review: 2 });
  expect(alone).toContain(svg(ReviewIcon));
  expect(alone).not.toContain(svg(WorkingIcon));
});

test("a state without a count has no segment and no divider", () => {
  const html = draw({ done: 1 });
  expect(count(html, "<svg")).toBe(1);
  expect(html).toContain(svg(DoneIcon));
  expect(html).not.toContain("bar-divider");
});

test("each segment keeps its words for screen readers, until the panel says them", () => {
  const html = draw({ coding: 1, review: 2 });
  expect(html.match(/(?<=<span class="sr-only">)[^<]+/g)).toEqual([
    "1 task being coded",
    "2 tasks in review",
  ]);
  expect(html).toContain('<div class="bar" aria-hidden="false"');
  const open = createElement(Bar, { marks: [], asleep: 1, offline: false, open: true });
  expect(renderToStaticMarkup(open)).toContain('aria-hidden="true" data-state="asleep"');
});

test("a queue alone has its own icon, and nothing moves", () => {
  const html = draw({ queued: 3 });
  expect(html).toContain(`${svg(QueuedIcon)}<span aria-hidden="true">3</span>`);
  expect(html).toContain('<span class="sr-only">3 tasks in queue</span>');
  expect(count(html, "<svg")).toBe(1);
  expect(html).not.toContain("status-breathe");
});

test("a count of stuck tasks alone keeps its icon and its place, and only asks it to be still", () => {
  const bar = (still: boolean) => {
    const marks: Tally[] = [{ kind: "coding", count: 1, still }];
    return renderToStaticMarkup(createElement(Bar, { marks, asleep: 0, offline: false, open: false }));
  };
  expect(bar(true)).toContain('<span class="segment" data-still="true">');
  expect(bar(true).replace(' data-still="true"', "")).toBe(bar(false));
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
