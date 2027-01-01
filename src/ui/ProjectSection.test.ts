// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ago, branch, commit, issue, NOW, pull, queuedRun, repo, run } from "../domain/fixtures";
import { buildProject } from "../domain/stage";
import { ProjectSection } from "./ProjectSection";

let root: Root;
let page: HTMLElement;
const onEdit = vi.fn();
const onOpen = vi.fn();

beforeEach(() => {
  // Tells React that `act` is there on purpose.
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});

afterEach(() => {
  act(() => root.unmount());
  page.remove();
  onEdit.mockClear();
  onOpen.mockClear();
  vi.restoreAllMocks();
});

/** One task just finished, two earlier, and two in the queue. */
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
        label: "app",
        color: undefined,
        now,
        onOpen,
        onEdit,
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

test("a stuck task says why and opens its run if it has one, any other its pull request or issue", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const opened = () => {
    click(".item");
    return open.mock.lastCall?.[0];
  };
  const openPulls = [pull(2)];
  const stuck = queuedRun(5, "PR 2", 3, { name: "CI" });
  draw({ openPulls, runs: [stuck] });
  const line = () => [find(".row2").textContent, find(".item .glyph").classList.contains("glyph-dim")];
  expect(line()).toEqual(["waiting for runner", true]);
  expect(opened()).toBe("https://github.com/o/app/actions/runs/5");

  draw({ openPulls, runs: [{ ...stuck, status: "in_progress" }] });
  expect(line()).toEqual(["in review", false]);
  expect(opened()).toBe("https://github.com/o/app/pull/2");
  // A failed run has the logs that say why.
  const openIssues = [issue(1, ["in-progress"])];
  draw({ openIssues, runs: [run(8, "Issue 1", { status: "completed", conclusion: "failure" })] });
  expect(line()).toEqual(["Claude Code · run failed", true]);
  expect(opened()).toBe("https://github.com/o/app/actions/runs/8");
  // Claude at work has a run too, but the issue says more.
  draw({ openIssues, runs: [run(9, "Issue 1")] });
  expect(opened()).toBe("https://github.com/o/app/issues/1");
});

test("an open queue stays open when a task joins it", () => {
  draw();
  click(".counter");
  draw({ ...PROJECT, openIssues: [...PROJECT.openIssues, issue(6, ["ready"])] });
  expect(state()).toEqual(OPEN);
  expect(titles(find(".drawer"))).toEqual(["Issue 1", "Issue 2", "Issue 6"]);
});

test("the band has the name, the crayon right after it, the time since the last work, and its chevron", () => {
  draw();
  const time = find(".done-today");
  expect(time.textContent).toBe("5m ago");
  expect([...find(".project > .project-band").children].map((part) => part.className)).toEqual([
    "project-name",
    "crayon",
    "done-today",
    "band-open",
  ]);
  // Said only once, and under the button that covers the band.
  expect(time.closest("button")).toBeNull();
  expect(page.querySelectorAll(".done-today")).toHaveLength(1);

  draw(PROJECT, NOW + 30 * 60_000);
  expect(find(".project-band .done-today").textContent).toBe("35m ago");

  // A minute has not passed yet since Claude started.
  const openIssues = [issue(1, ["in-progress"], { createdAt: ago(3 * 60) })];
  draw({ openIssues, runs: [run(1, "Issue 1", { run_started_at: ago(0.5) })] });
  expect(find(".project-band .done-today").textContent).toBe("just now");
});

test("the tray holds what just finished and nothing else, and is not there when it would be empty", () => {
  draw();
  const tray = find(".finished");
  expect(titles(tray)).toEqual(["Issue 3"]);
  expect([...tray.children].map((line) => line.className)).toEqual(["item item-done"]);
  // The two tasks finished earlier are not counted.
  expect(page.textContent).not.toMatch(/\+2|done today/);

  // Issue 3 finished 5 minutes before NOW, so half an hour later it is not news anymore.
  draw(PROJECT, NOW + 30 * 60_000);
  expect(page.querySelector(".finished")).toBeNull();
  expect(find(".project").lastElementChild).toBe(find(".drawer"));

  draw({ openIssues: [issue(1, ["in-progress"])] });
  expect(page.querySelector(".finished")).toBeNull();
  expect(find(".project").lastElementChild).toBe(find(".item"));
});

test("the band opens the page of the project, its name the repo and the crayon its settings", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  draw();
  const band = find(".band-open");
  expect(band.getAttribute("aria-label")).toBe("Show the runs of app");
  // Not like a button: a chevron without a word.
  expect([band.textContent, band.children.length]).toEqual(["", 1]);
  click(".band-open");
  expect(onOpen).toHaveBeenCalledOnce();
  expect(onEdit).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();

  expect(find(".crayon").getAttribute("aria-label")).toBe("Customize app");
  expect(find(".crayon").title).toBe("Customize");
  click(".crayon");
  expect(onEdit).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();

  click(".project-name");
  expect(open).toHaveBeenCalledExactlyOnceWith("https://github.com/o/app", "_blank", expect.anything());
  expect(onEdit).toHaveBeenCalledOnce();
  expect(onOpen).toHaveBeenCalledOnce();
});

test("without a queue, there is no empty drawer", () => {
  draw({ closedIssues: PROJECT.closedIssues });
  expect(page.querySelector(".finished")).not.toBeNull();
  expect(page.querySelector(".counter, .drawer")).toBeNull();
});

test("a direct-commit session has the commit mark, its two rows, and opens its commits", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const sarah = { login: "sarahc", name: "Sarah Chen" };
  const signed = (subject: string) => `${subject}\n\nCo-Authored-By: Claude Opus 5.6 <a@b>`;
  const commits = [
    commit("b", 4, sarah, signed("Jellyfin sync")),
    commit("a", 9, sarah, signed("Subtitles")),
  ];
  draw({ branches: [branch("main", commits)], openIssues: [issue(1, ["in-progress"])] });
  const [session, task] = [...page.querySelectorAll<HTMLElement>(".item")];
  expect(session?.querySelector(".row1")?.textContent).toBe("Jellyfin syncmain");
  expect(session?.querySelector(".row2")?.textContent).toBe(
    "Sarah · Claude Code · 2 commits · pushed 4m ago",
  );
  expect(session?.dataset.stage).toBe("coding");
  // A dot like any task being coded, with a line through it.
  const shapes = (line?: HTMLElement) =>
    [...(line?.querySelector(".glyph")?.children ?? [])].map((s) => s.tagName);
  expect([shapes(session), shapes(task)]).toEqual([["circle", "path"], ["circle"]]);
  act(() => session?.click());
  expect(open).toHaveBeenCalledExactlyOnceWith(
    "https://github.com/o/app/commits/main",
    "_blank",
    expect.anything(),
  );
  expect(page.querySelector(".quiet-footer")).toBeNull();
});

test("someone else on the same file is named at the end of the second row, and nowhere else", () => {
  const [ann, sarah] = [{ login: "ann" }, { login: "sarahc", name: "Sarah Chen" }];
  const files = { nodes: [{ path: "queue.ts" }] };
  const openPulls = [
    pull(1, [], { author: ann, files }),
    pull(2, [], { author: sarah, files, mergeable: "CONFLICTING" }),
  ];
  draw({ openPulls });
  const rows = [...page.querySelectorAll(".item")].map((line) => line.querySelector(".row2")?.textContent);
  expect(rows).toEqual(["ann · in review · also edited by Sarah", "Sarah · merge conflict"]);
  expect(page.querySelectorAll(".row2-overlap")).toHaveLength(1);
});

test("what was pushed by hand is one quiet line under everything else, with nothing to click", () => {
  const sarah = { login: "sarahc", name: "Sarah Chen" };
  const branches = [branch("main", [commit("b", 18, sarah), commit("a", 20, sarah)])];
  draw({ ...PROJECT, branches });
  const footer = find(".quiet-footer");
  expect([...footer.children].map((part) => part.textContent)).toEqual([
    "Sarah pushed 2 commits to main",
    "18m ago",
  ]);
  expect(find(".project").lastElementChild).toBe(footer);
  expect(footer.previousElementSibling).toBe(find(".finished"));
  expect(footer.closest("button") ?? footer.querySelector("button, a, svg")).toBeNull();
  expect(titles(page)).not.toContain("Commit b");
});
