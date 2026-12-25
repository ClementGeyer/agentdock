import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { AsleepIcon } from "./StatusIcons";

test("asleep is one filled crescent, with nothing around it that could read as a spinner", () => {
  const html = renderToStaticMarkup(createElement(AsleepIcon));
  expect(html).toContain("M7.65 2.80A5.70 5.70 0 1 0 13.19 8.84A4.20 4.20 0 0 1 7.65 2.80Z");
  expect(html).toContain("#D0D7E3");
  expect(html).not.toContain("<circle");
  expect(html.match(/<path/g)).toHaveLength(1);
  expect(html).not.toMatch(/opacity|stroke/i);
});
