// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ago, issue, NOW, repo } from "../domain/fixtures";
import { buildProject } from "../domain/stage";
import { ProjectSection } from "./ProjectSection";

let root: Root;
let page: HTMLElement;

beforeEach(() => {
  // Tells React that `act` is there on purpose.
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => root.unmount());
  page.remove();
  vi.restoreAllMocks();
});

/** One task just finished, two earlier today, and two in the queue. */
const PROJECT = {
  openIssues: [issue(1, ["ready"]), issue(2, ["ready"])],
  closedIssues: [
    issue(3, [], { closedAt: ago(5) }),
    issue(4, [], { closedAt: ago(90) }),
    issue(5, [], { closedAt: ago(120) }),
  ],
};

const draw = (data: Parameters<typeof repo>[0] = PROJECT, now = NOW) =>
  act(() =>
    root.render(
      createElement(ProjectSection, {
        project: buildProject(repo(data), NOW),
        color: undefined,
        now,
        onEdit: () => {},
      }),
    ),
  );

function find(selector: string) {
  const found = page.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`Nothing for ${selector}`);
  return found;
}
const click = (selector: string) => act(() => find(selector).click());
const titles = (inside: Element) => [...inside.querySelectorAll(".item-title")].map((t) => t.textContent);

/** The three things that say whether the drawer is open. They must always agree. */
const state = () => ({
  expanded: find(".counter").getAttribute("aria-expanded"),
  open: find(".drawer").hasAttribute("data-open"),
  inert: find(".drawer").hasAttribute("inert"),
});
const OPEN = { expanded: "true", open: true, inert: false };
const CLOSED = { expanded: "false", open: false, inert: true };

test("the queue opens and closes on click, right under its counter", () => {
  draw();
  expect(state()).toEqual(CLOSED);
  const drawer = find(".counter + .drawer");
  const lines = [...drawer.querySelectorAll("button")];
  expect(titles(drawer)).toEqual(["Issue 1", "Issue 2"]);
  // The only drawer: finished work has none.
  expect(page.querySelectorAll(".drawer, [inert], [aria-expanded]")).toHaveLength(2);

  for (const expected of [OPEN, CLOSED, OPEN]) {
    click(".counter");
    expect(state()).toEqual(expected);
    // The same elements, or there would be nothing to animate.
    expect(find(".counter + .drawer")).toBe(drawer);
    expect([...drawer.querySelectorAll("button")]).toEqual(lines);
  }
});

test("the counter says how many tasks wait, with an arrow, whatever else is going on", () => {
  const queue = (...numbers: number[]) => numbers.map((n) => issue(n, ["ready"]));
  for (const [openIssues, words] of [
    [queue(1), "1 task in queue"],
    [queue(1, 2, 3), "3 tasks in queue"],
    [[issue(9, ["in-progress"]), ...queue(1, 2, 3)], "3 tasks in queue"],
  ] as const) {
    draw({ openIssues: [...openIssues] });
    expect(find(".counter").textContent).toBe(words);
    expect(find(".counter").querySelectorAll("svg")).toHaveLength(1);
    click(".counter");
    expect(find(".counter").textContent).toBe(words);
    click(".counter");
  }
});

test("a queued task has its title and number, and opens its issue", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  draw();
  click(".counter");
  expect(open).not.toHaveBeenCalled();
  expect(find(".drawer .item-queued").textContent).toBe("Issue 1#1");
  click(".drawer .item-queued");
  expect(open).toHaveBeenCalledExactlyOnceWith(
    "https://github.com/o/app/issues/1",
    "_blank",
    expect.anything(),
  );
});

test("an open queue stays open when a task joins it", () => {
  draw();
  click(".counter");
  draw({ ...PROJECT, openIssues: [...PROJECT.openIssues, issue(6, ["ready"])] });
  expect(state()).toEqual(OPEN);
  expect(titles(find(".drawer"))).toEqual(["Issue 1", "Issue 2", "Issue 6"]);
});

test("earlier finished work is a plain line, under what just finished", () => {
  draw();
  const tray = find(".finished");
  expect(titles(tray)).toEqual(["Issue 3"]);
  const summary = find(".done-today");
  expect(summary.textContent).toBe("2 tasks done today");
  expect(tray.lastElementChild).toBe(summary);
  // Nothing to click: the only button of the tray is the task that just finished.
  expect(summary.closest("button")).toBeNull();
  expect(tray.querySelectorAll("button")).toHaveLength(1);
  expect(tray.querySelector("svg:not(.glyph), .drawer, [aria-expanded]")).toBeNull();
  expect(page.textContent).not.toContain("+2");

  // Issue 3 finished 5 minutes before NOW, so half an hour later it is not news anymore.
  draw(PROJECT, NOW + 30 * 60_000);
  expect(titles(find(".finished"))).toEqual([]);
  expect(find(".done-today").textContent).toBe("3 tasks done today");
});

test("one earlier task is in the singular, and without any there is no line", () => {
  const busy = { openIssues: [issue(1, ["in-progress"])] };
  draw({ ...busy, closedIssues: [issue(4, [], { closedAt: ago(90) })] });
  expect(find(".done-today").textContent).toBe("1 task done today");

  draw({ ...busy, closedIssues: [issue(3, [], { closedAt: ago(5) })] });
  expect(titles(find(".finished"))).toEqual(["Issue 3"]);
  expect(page.querySelector(".done-today")).toBeNull();

  draw(busy);
  expect(page.querySelector(".finished, .done-today")).toBeNull();
  expect(page.textContent).not.toContain("done today");
});

test("without a queue, there is no empty drawer", () => {
  draw({ closedIssues: PROJECT.closedIssues });
  expect(page.querySelector(".finished")).not.toBeNull();
  expect(page.querySelector(".counter, .drawer")).toBeNull();
});
