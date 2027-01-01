import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Glyph } from "./Marks";
import { AsleepIcon, QueuedIcon, ReviewIcon, WorkingIcon } from "./StatusIcons";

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

test("review and queued have the shapes of their tasks, one pixel further on a larger square, and stay still", () => {
  const draw = (icon: typeof ReviewIcon) => renderToStaticMarkup(createElement(icon));
  const glyph = (kind: "review" | "queued") => renderToStaticMarkup(createElement(Glyph, { kind }));

  const dashes = 'pathLength="24" stroke-dasharray="1.6 1.4"';
  expect(glyph("review")).toContain(`<circle cx="7" cy="7" r="4.5" stroke="currentColor" ${dashes}`);
  expect(draw(ReviewIcon)).toContain('<circle cx="8" cy="8" r="4.5" stroke="#74A9F7"');
  expect(draw(ReviewIcon)).toContain(dashes);

  expect(glyph("queued")).toContain('<path d="M2.5 3.5h9M2.5 7h9M2.5 10.5h5" stroke="currentColor"');
  expect(draw(QueuedIcon)).toContain('<path d="M3.5 4.5h9M3.5 8h9M3.5 11.5h5" stroke="#8A929C"');

  for (const icon of [ReviewIcon, QueuedIcon]) {
    // The weight and the ends of the lines, which the marks get from `.glyph`.
    expect(draw(icon)).toContain('stroke-width="1.7" stroke-linecap="round"');
    expect(draw(icon)).not.toContain("status-");
  }
});

test("a stuck task keeps the mark of its stage, dimmed", () => {
  for (const kind of ["coding", "review"] as const) {
    const [usual, dim] = [false, true].map((dim) =>
      renderToStaticMarkup(createElement(Glyph, { kind, dim })),
    );
    expect(usual).toContain('class="glyph"');
    expect(dim).toBe(usual?.replace('class="glyph"', 'class="glyph glyph-dim"'));
  }
});
