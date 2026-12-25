import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Glyph } from "./Marks";
import { AsleepIcon, NeedsInputIcon, WorkingIcon } from "./StatusIcons";

test("asleep is one filled crescent, with nothing around it that could read as a spinner", () => {
  const html = renderToStaticMarkup(createElement(AsleepIcon));
  expect(html).toContain("M7.65 2.80A5.70 5.70 0 1 0 13.19 8.84A4.20 4.20 0 0 1 7.65 2.80Z");
  expect(html).toContain("#D0D7E3");
  expect(html).not.toContain("<circle");
  expect(html.match(/<path/g)).toHaveLength(1);
  expect(html).not.toMatch(/opacity|stroke/i);
});

test("working is one silver bar and two amber ones, all at full opacity", () => {
  const html = renderToStaticMarkup(createElement(WorkingIcon));
  expect(html.match(/(?<=<path d=")[^"]+/g)).toEqual([
    "M2.5 11.5 5 4.5h2.2L4.7 11.5Z",
    "M6.9 11.5 9.4 4.5h2.2l-2.5 7Z",
    "M11.3 11.5 13.8 4.5H16l-2.5 7Z",
  ]);
  expect(html.match(/(?<= fill=")#[^"]+/g)).toEqual(["#D0D7E3", "#FBBF24", "#FBBF24"]);
  expect(html).toContain('class="status-breathe"');
  expect(html).not.toMatch(/opacity/i);
});

test("needs input is a coral diamond with an exclamation mark, without rings that read as a recording", () => {
  const html = renderToStaticMarkup(createElement(NeedsInputIcon));
  expect(html).toContain('<g class="status-pulse"><path d="M8 3.4 12.6 8 8 12.6 3.4 8Z"');
  expect(html).toContain('fill="#F87171" fill-opacity="0.12" stroke="#F87171" stroke-width="1.3"');
  expect(html).toContain('<path d="M8 5.75v2.15" stroke="#F87171"');
  expect(html.match(/<circle/g)).toHaveLength(1);
  expect(html).toContain('<circle cx="8" cy="9.75" r="0.7" fill="#F87171"');
});

test("a failed task has the same diamond, and a question keeps its speech bubble", () => {
  const broken = renderToStaticMarkup(createElement(Glyph, { kind: "broken" }));
  expect(broken).toContain('<path d="M7 2.4 11.6 7 7 11.6 2.4 7Z" fill="currentColor" fill-opacity="0.12"');
  expect(broken).toContain('<path d="M7 4.75v2.15" stroke="currentColor"');
  expect(broken).toContain('<circle cx="7" cy="8.75" r="0.7" fill="currentColor"');
  expect(broken).not.toContain("<rect");
  const answer = renderToStaticMarkup(createElement(Glyph, { kind: "answer" }));
  expect(answer).toContain("M7 1a6 6 0 1 1-3.1 11.1L1.4 12.8l.6-2.6A6 6 0 0 1 7 1Z");
  expect(answer).not.toContain("M7 2.4 11.6 7");
});
