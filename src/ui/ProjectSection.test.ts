// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";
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

/** The three things that say whether a drawer is open. They must always agree. */
const state = ({ button, drawer }: { button: string; drawer: string }) => ({
  expanded: find(button).getAttribute("aria-expanded"),
  open: find(drawer).hasAttribute("data-open"),
  inert: find(drawer).hasAttribute("inert"),
});
const OPEN = { expanded: "true", open: true, inert: false };
const CLOSED = { expanded: "false", open: false, inert: true };

const DONE = { button: ".more-done", drawer: ".finished .drawer" };
const QUEUE = { button: ".counter", drawer: ".counter + .drawer" };

test.each([
  { name: "finished today", own: DONE, other: QUEUE, tasks: ["Issue 4", "Issue 5"] },
  { name: "queued", own: QUEUE, other: DONE, tasks: ["Issue 1", "Issue 2"] },
])("the $name drawer opens and closes on click, and leaves the other alone", ({ own, other, tasks }) => {
  draw();
  expect(state(own)).toEqual(CLOSED);
  const drawer = find(own.drawer);
  const lines = [...drawer.querySelectorAll("button")];
  expect(titles(drawer)).toEqual(tasks);

  for (const expected of [OPEN, CLOSED, OPEN]) {
    click(own.button);
    expect(state(own)).toEqual(expected);
    expect(state(other)).toEqual(CLOSED);
    // The same elements, or there would be nothing to animate.
    expect(find(own.drawer)).toBe(drawer);
    expect([...drawer.querySelectorAll("button")]).toEqual(lines);
  }
});

test("what just finished stays out of the drawer, and the counters stay in reach", () => {
  draw();
  const inert = [...page.querySelectorAll("[inert]")];
  expect(inert).toHaveLength(2);
  expect(inert.flatMap(titles)).not.toContain("Issue 3");
  expect(titles(find(".finished"))).toContain("Issue 3");
  for (const button of [".counter", ".more-done"]) expect(find(button).closest("[inert]")).toBeNull();
});

test("the number gives way to the arrow alone while the drawer is open", () => {
  draw();
  expect(find(".more-done").textContent).toBe("+2");
  click(".more-done");
  expect(find(".more-done").textContent).toBe("");
  expect(find(".more-done").getAttribute("aria-label")).toBe("2 more finished today");
  click(".more-done");
  expect(find(".more-done").textContent).toBe("+2");
});

test("an open drawer stays open when a task joins it", () => {
  draw();
  click(".more-done");
  // Issue 3 finished 5 minutes before NOW, so half an hour later it is not news anymore.
  draw(PROJECT, NOW + 30 * 60_000);
  expect(state(DONE)).toEqual(OPEN);
  expect(titles(find(".finished .drawer"))).toEqual(["Issue 3", "Issue 4", "Issue 5"]);
});

test("without a queue or older work, there is no empty drawer", () => {
  draw({ closedIssues: [issue(3, [], { closedAt: ago(5) })] });
  expect(page.querySelector(".finished")).not.toBeNull();
  expect(page.querySelector(".drawer")).toBeNull();
});
