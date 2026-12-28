// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { systemName } from "../domain/feedback";
import { ago, check, issue, NOW, pull, repo, run } from "../domain/fixtures";
import { buildProject } from "../domain/stage";
import { tally } from "../domain/tally";
import { DEFAULTS } from "../state/settings";
import type { Updater } from "../state/useUpdater";
import { Panel, type View } from "./Panel";
import { AsleepIcon, DoneIcon, NeedsInputIcon, QueuedIcon, ReviewIcon, WorkingIcon } from "./StatusIcons";
import { autostartLabel } from "./words";

const updater: Updater = { version: "1.0.0", state: { step: "off" }, check: () => {}, install: () => {} };

const panel = (
  repos: Parameters<typeof repo>[0][] | null,
  sample = false,
  pinned = false,
  view: View = "work",
  setView: (view: View) => void = () => {},
  dev = false,
) => {
  const projects = repos?.map((r) => buildProject(repo(r), NOW)) ?? null;
  return createElement(Panel, {
    ref: null,
    dock: { projects, repos: [], syncedAt: NOW, error: null, sample, refresh: () => {} },
    marks: tally(projects ?? [], NOW),
    open: true,
    now: NOW,
    dev,
    settings: { ...DEFAULTS, pinned, colors: { "o/sample-portfolio": "teal" } },
    updater,
    update: () => {},
    view,
    setView,
  });
};
const draw = (...args: Parameters<typeof panel>) => renderToStaticMarkup(panel(...args));
const svg = (icon: typeof DoneIcon, size?: number) => renderToStaticMarkup(createElement(icon, { size }));
const count = (html: string, part: string) => html.split(part).length - 1;
const header = (html: string) => html.slice(0, html.indexOf("</header>"));
const body = (html: string) => html.slice(html.indexOf("</header>"));
/** What the eye reads in the header: no attribute, no tooltip, nothing kept for screen readers. */
const seen = (html: string) =>
  header(html)
    .slice(html.indexOf("<header>"))
    .replace(/<span (class="sr-only"|role="tooltip")[^>]*>[^<]*<\/span>|<[^>]+>/g, "|")
    .split("|")
    .filter(Boolean);

const ASLEEP = ["sample-portfolio", "sample-archive", "sample-intranet-and-booking"].map((name) => ({
  repo: `o/${name}`,
  url: `https://github.com/o/${name}`,
}));
const BUSY = {
  repo: "o/busy",
  openIssues: [issue(1, ["in-progress"]), issue(2, ["in-progress"])],
  openPulls: [pull(9, [check("ci", null)])],
  closedIssues: [issue(3, [], { closedAt: ago(5) })],
};

test("everything asleep: the crescent alone, with the words and the real count as its label", () => {
  const html = draw(ASLEEP);
  expect(header(html)).toContain(svg(AsleepIcon));
  expect(header(html)).toMatch(
    /<span class="marks-asleep" role="img" aria-label="All asleep, 3 asleep" title="All asleep, 3 asleep"><svg/,
  );
  expect(header(html)).not.toMatch(/All asleep<\/strong>|<small>3 asleep<\/small>/);
  expect(seen(html)).toEqual([]);
  expect(header(html)).not.toContain('class="segment"');
  expect(html).not.toMatch(/idle|nothing running/i);
});

test("busy: the icons of the bar with their counts, and no summary text", () => {
  const html = draw([BUSY, { openIssues: [issue(4, ["blocked"])] }, ...ASLEEP]);
  const top = header(html);
  const icons = [NeedsInputIcon, WorkingIcon, ReviewIcon, DoneIcon];
  const places = icons.map((icon) => top.indexOf(svg(icon)));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(top.match(/(?<=<span aria-hidden="true">)\d+/g)).toEqual(["1", "2", "1", "1"]);
  expect(top).toContain('title="2 tasks being coded"');
  expect(top).toContain('title="1 task in review"');
  expect(top).toContain('title="1 task needs you"');
  expect(top).toContain('<span class="sr-only">1 task needs you</span>');
  expect(top).not.toContain("1 task needs you</strong>");
  expect(top).not.toContain("asleep");
  expect(seen(html)).toEqual(["1", "2", "1", "1"]);

  // Two tasks being coded and one in review: a count each, with its words out of sight.
  const busy = header(draw([BUSY]));
  expect(busy).toContain(svg(WorkingIcon));
  expect(busy).toContain(svg(ReviewIcon));
  expect(busy).toContain('<span class="sr-only">2 tasks being coded</span>');
  expect(busy).toContain('<span class="sr-only">1 task in review</span>');
  expect(busy).not.toContain('class="headline"');
  expect(seen(draw([BUSY]))).toEqual(["2", "1", "1"]);
});

test("the queue has its own icon in the header, only when there is nothing else to count", () => {
  const queue = { repo: "o/queue", openIssues: [issue(1, ["ready"]), issue(2, ["ready"])] };
  const alone = draw([queue, ...ASLEEP]);
  expect(header(alone)).toContain(svg(QueuedIcon));
  expect(header(alone)).not.toContain(svg(WorkingIcon));
  expect(header(alone)).toContain('title="2 tasks in queue"');
  expect(header(alone)).toContain('<span class="sr-only">2 tasks in queue</span>');
  expect(seen(alone)).toEqual(["2"]);

  const review = { repo: "o/review", openPulls: [pull(9, [check("ci", null)])] };
  const reviewing = draw([queue, review]);
  expect(header(reviewing)).toContain(svg(ReviewIcon));
  expect(header(reviewing)).not.toContain(svg(QueuedIcon));
  expect(seen(reviewing)).toEqual(["1"]);
});

test("asleep projects take one small card each, under the busy ones", () => {
  const html = body(draw([BUSY, ...ASLEEP]));
  expect(html.indexOf('class="project"')).toBeLessThan(html.indexOf('class="asleep"'));
  expect(html).toContain("<h2>3 asleep</h2>");
  const rows = html.split('class="asleep-row"').slice(1);
  expect(rows).toHaveLength(3);
  rows.forEach((row, i) => {
    const name = ASLEEP[i]?.repo.slice(2);
    // The band of a busy project, which has the color of the project.
    expect(row).toMatch(/^[^>]*><div class="project-band"><svg/);
    const parts = [svg(AsleepIcon, 14), `class="project-name">${name}<`, `"Customize ${name}"`];
    const places = parts.map((part) => row.indexOf(part));
    expect(places.every((p) => p > 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    // The crescent says it: no word on the right of the name.
    expect(row).not.toMatch(/asleep-tag|>Asleep</);
  });
  expect(html).toContain('class="asleep-row" data-color="teal"');
  // The band says the color: no dot next to it.
  expect(html).not.toContain("asleep-dot");
});

test("an asleep project says when it was last worked on, however long ago, but not when it was maintained", () => {
  const closed = (minutes: number) => [issue(1, [], { createdAt: ago(9999), closedAt: ago(minutes) })];
  const ended = { status: "completed", conclusion: "success" };
  const maintenance = [
    run(1, "Next issue", { ...ended, name: "Next issue", event: "schedule" }),
    run(2, "Issue 1", { ...ended, conclusion: "skipped" }),
  ];
  const [recent, old, idle] = ASLEEP;
  const html = body(
    draw([
      { ...recent, closedIssues: closed(3 * 60) },
      { ...old, closedIssues: closed(2 * 24 * 60), runs: maintenance },
      { ...idle, runs: maintenance },
      { repo: "o/coded", runs: [run(3, "Issue 1", { ...ended, updated_at: ago(12) })] },
    ]),
  );
  const page = document.createElement("div");
  page.innerHTML = html;
  const cards = [...page.querySelectorAll(".asleep-row")];
  expect(cards.map((card) => card.querySelector(".done-today")?.textContent)).toEqual([
    "3h ago",
    "2d ago",
    "No agent runs yet",
    "12m ago",
  ]);
  expect(html).not.toContain("done today");
  for (const card of cards) {
    // The band is the whole card: nothing under it.
    expect([...card.children].map((part) => part.className)).toEqual(["project-band"]);
    // The crayon is right after the name, and the time is at the end, with nothing to open.
    const parts = [...(card.firstElementChild?.children ?? [])];
    expect(parts[0]?.outerHTML).toBe(svg(AsleepIcon, 14));
    expect(parts.slice(1).map((part) => part.className)).toEqual(["project-name", "crayon", "done-today"]);
    expect(card.querySelector("button .done-today, .done-today button")).toBeNull();
  }
  expect(html).not.toMatch(/class="(drawer|counter|item)|aria-expanded/);
});

test("on an asleep card, the name opens the repo and the crayon only its page", () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const setView = vi.fn();
  const place = document.createElement("div");
  const root = createRoot(place);
  act(() => root.render(panel(ASLEEP, false, false, "work", setView)));
  const click = (selector: string) =>
    act(() => place.querySelector<HTMLElement>(`.asleep-row ${selector}`)?.click());

  click(".done-today");
  expect(open).not.toHaveBeenCalled();
  expect(setView).not.toHaveBeenCalled();

  click(".crayon");
  expect(setView).toHaveBeenCalledExactlyOnceWith({ project: "o/sample-portfolio" });
  expect(open).not.toHaveBeenCalled();

  click(".project-name");
  expect(open).toHaveBeenCalledExactlyOnceWith(
    "https://github.com/o/sample-portfolio",
    "_blank",
    expect.anything(),
  );
  expect(setView).toHaveBeenCalledOnce();
  act(() => root.unmount());
  open.mockRestore();
});

test("two followed repos with the same name show their owner, busy or asleep, and the others do not", () => {
  const names = (repos: Parameters<typeof draw>[0], view?: View) => {
    const place = document.createElement("div");
    place.innerHTML = draw(repos, false, false, view);
    const texts = (selector: string) => [...place.querySelectorAll(selector)].map((e) => e.textContent);
    const labels = (selector: string) =>
      [...place.querySelectorAll(selector)].map((e) => e.getAttribute("aria-label"));
    return {
      busy: texts(".project .project-name"),
      asleep: texts(".asleep-row .project-name"),
      sections: labels(".project"),
      crayons: labels(".crayon"),
      title: place.querySelector("h1")?.textContent,
    };
  };
  const twins = [{ ...BUSY, repo: "ann/app" }, { ...BUSY, repo: "ann/site" }, { repo: "bob/App" }];
  expect(names(twins)).toMatchObject({
    busy: ["ann/app", "site"],
    asleep: ["bob/App"],
    sections: ["ann/app", "site"],
    crayons: ["Customize ann/app", "Customize site", "Customize bob/App"],
  });
  expect(names(twins, { project: "bob/App" }).title).toBe("bob/App");
  expect(names(twins, { project: "ann/site" }).title).toBe("site");
  // Once the other one is not followed anymore, the name is enough.
  expect(names(twins.slice(0, 2))).toMatchObject({ busy: ["app", "site"], asleep: [] });
});

const WORKFLOW = "--model claude-opus-5-6 --effort xhigh";
/** Tasks being coded, each with its running Claude Code run. */
const running = (...numbers: number[]) => ({
  openIssues: numbers.map((n) => issue(n, ["in-progress"])),
  runs: numbers.map((n) => run(n, `Issue ${n}`)),
  workflow: WORKFLOW,
});
/** The markup of each active line. */
const lines = (html: string) => html.match(/<button type="button" class="item" .*?<\/button>/gs) ?? [];

test("a full line has its model under the track, and only numbers next to the current step", () => {
  const comments = {
    nodes: [
      { author: { login: "claude" }, body: "- [x] Read\n- [ ] Build the contact form", createdAt: ago(5) },
    ],
  };
  const coding = { ...running(1), openIssues: [issue(1, ["in-progress"], { comments })] };
  const review = {
    openPulls: [pull(9, [check("ci", null)], { headRefName: "claude/issue-1-x" })],
    workflow: "--model claude-opus-5-6",
  };
  const drawn = lines(draw([coding, review]));
  expect(drawn).toHaveLength(2);
  for (const line of drawn) {
    expect(line).toContain("data-under=");
    expect(line.indexOf('class="track"')).toBeLessThan(line.indexOf('class="item-model"'));
    expect(line).toMatch(/<span class="item-model">[^<]+<\/span><\/button>$/);
    const status = line.slice(line.indexOf('class="item-status"'), line.indexOf('class="track"'));
    expect(status).not.toMatch(/Claude|Opus/);
    expect(status).toContain("item-ref");
  }
  expect(drawn[0]).toContain('class="item-model">Claude Opus 5.6 · xhigh</span>');
  expect(drawn[0]).toContain('class="item-detail">Build the contact form</span>');
  expect(drawn[0]).toContain('class="item-steps">1/2</span>');
  // This pull request only says that Claude wrote it.
  expect(drawn[1]).toContain('class="item-model">Claude</span>');
});

test("the model line says what is known, and is not there without an AI", () => {
  const plain = draw([{ ...running(1), workflow: "claude_args: --max-turns 40" }]);
  expect(plain).toContain('class="item-model">Claude</span>');
  const nobody = draw([{ ...running(1), runs: [] }]);
  expect(lines(nobody)).toHaveLength(1);
  expect(nobody).not.toMatch(/item-model|data-under/);
});

test("many tasks at once, in one repo or several, all keep their full line", () => {
  const comments = {
    nodes: [{ author: { login: "claude" }, body: "- [x] Read\n- [ ] Add tests", createdAt: ago(5) }],
  };
  const coding = (...numbers: number[]) => ({
    ...running(...numbers),
    openIssues: numbers.map((n) => issue(n, ["in-progress"], { comments })),
  });
  const review = {
    openPulls: [6, 7].map((n) => pull(n, [check("ci", null)], { headRefName: `claude/issue-${n}-x` })),
    workflow: WORKFLOW,
  };
  const failed = {
    openPulls: [pull(8, [check("ci", "FAILURE")], { headRefName: "claude/issue-8-x" })],
    workflow: WORKFLOW,
  };
  for (const [repos, total] of [
    [[coding(1, 2, 3, 4, 5)], 5],
    [[1, 2, 3, 4, 5].map((n) => coding(n)), 5],
    [[coding(1, 2, 3), coding(4, 5), review, failed], 8],
  ] as const) {
    const drawn = lines(draw([...repos]));
    expect(drawn).toHaveLength(total);
    for (const line of drawn) {
      expect(line).toMatch(/class="item-status"><strong>[^<]+<\/strong><span class="item-detail">[^<]+</);
      expect(line).toMatch(/class="item-ref">(PR )?#\d</);
      expect(count(line, 'class="track"')).toBe(1);
      expect(count(line, 'class="item-model"')).toBe(1);
    }
  }
  const crowd = lines(draw([coding(1, 2, 3, 4, 5)]));
  for (const line of crowd) {
    expect(line).toContain('class="item-detail">Add tests</span>');
    expect(line).toContain('class="item-steps">1/2</span>');
    expect(line).toContain('class="item-model">Claude Opus 5.6 · xhigh</span>');
  }
  // The same line, alone or in a crowd.
  expect(crowd[0]).toBe(lines(draw([coding(1)]))[0]);
});

test("a task that needs Clément has its model line, and its reference on the title row", () => {
  const blocked = {
    ...running(5),
    openIssues: [issue(5, ["blocked"])],
    runs: [run(5, "Issue 5", { status: "completed", conclusion: "success" })],
  };
  for (const html of [draw([blocked]), draw([blocked, running(1, 2, 3, 4)])]) {
    const line = lines(html).find((l) => l.includes('data-stage="attention"')) ?? "";
    const title = line.slice(line.indexOf('class="item-title"'), line.indexOf('class="item-status"'));
    expect(title).toContain('class="item-ref">#5</span><span class="item-time"');
    expect(count(line, "item-ref")).toBe(1);
    expect(line).toMatch(/<span class="item-model">Claude Opus 5\.6 · xhigh<\/span><\/button>$/);
  }
});

test("nobody is asleep before the first answer, or without a project", () => {
  expect(draw(null)).not.toMatch(/asleep/i);
  expect(draw([])).not.toMatch(/asleep/i);
  expect(draw([BUSY])).not.toMatch(/asleep/i);
});

test("without a followed repo, the panel says so in plain words and opens the repo picker in one click", () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const setView = vi.fn();
  const place = document.createElement("div");
  const root = createRoot(place);
  act(() => root.render(panel([], false, false, "work", setView)));

  const empty = place.querySelector(".empty");
  // The words, then the button right under them, and nothing else.
  expect([...(empty?.children ?? [])].map((part) => [part.tagName, part.textContent])).toEqual([
    ["P", "No repositories followed yet. Pick the GitHub repos you want to watch."],
    ["BUTTON", "Pick repositories"],
  ]);
  expect(place.querySelector(".scroll")?.textContent).not.toMatch(
    /No project to follow|label|ready|in-progress|blocked|settings/i,
  );
  const pick = empty?.querySelector<HTMLButtonElement>("button");
  expect(pick?.type).toBe("button");
  expect(pick?.className).toBe("button");
  expect(pick?.tabIndex).toBe(0);

  act(() => pick?.click());
  expect(setView).toHaveBeenCalledExactlyOnceWith("repos");
  act(() => root.render(panel([], false, false, "repos", setView)));
  expect(place.querySelector("h1")?.textContent).toBe("Followed repos");
  expect(place.querySelector(".empty")).toBeNull();
  act(() => root.unmount());
});

test("the empty state waits for the first answer, and leaves once a repo is followed", () => {
  expect(draw(null)).toContain('class="loading"');
  for (const html of [draw(null), draw([BUSY]), draw(ASLEEP)]) {
    expect(html).not.toMatch(/class="empty"|Pick repositories/);
  }
});

test("the header says when the data is a sample", () => {
  expect(count(header(draw([BUSY], true)), "Sample data")).toBe(1);
  expect(count(header(draw(ASLEEP, true)), "Sample data")).toBe(1);
  expect(seen(draw([BUSY], true))).toEqual(["2", "1", "1", "Sample data"]);
  expect(seen(draw(ASLEEP, true))).toEqual(["Sample data"]);
  expect(draw([BUSY])).not.toContain("Sample data");
});

test("the header icons say what they do in a pill of the panel, never in a native tooltip", () => {
  // Each button with the pill that describes it.
  const icons = (html: string) =>
    [
      ...header(html).matchAll(
        /<button([^>]*class="icon[ "][^>]*)>.*?<\/button><span role="tooltip" id="([^"]+)">([^<]+)</g,
      ),
    ].map(([, button = "", id, words]) => {
      expect(button).toContain(`aria-describedby="${id}"`);
      expect(button).not.toContain("title=");
      return [/aria-label="([^"]+)"/.exec(button)?.[1], /aria-pressed="([^"]+)"/.exec(button)?.[1], words];
    });
  expect(icons(draw(ASLEEP))).toEqual([
    ["Keep open", "false", "Keep open"],
    ["Settings", undefined, "Settings"],
  ]);
  expect(icons(draw(ASLEEP, false, true))).toEqual([
    ["Keep open", "true", "Close when the pointer leaves"],
    ["Settings", undefined, "Settings"],
  ]);
  // No other button.
  expect(count(header(draw(ASLEEP)), "<button")).toBe(2);
});

test("the dev build says so in the header of every page, and the stable app never does", () => {
  const views = ["work", "settings", "repos", "feedback", { project: "o/busy" }] as const;
  for (const view of views) {
    const [stable, dev] = [false, true].map((dev) => draw([BUSY], false, false, view, () => {}, dev));
    expect(count(header(dev ?? ""), '<span class="dev-badge">DEV</span>')).toBe(1);
    expect(stable).not.toMatch(/dev-badge|DEV/);
  }
  expect(seen(draw(ASLEEP, true, false, "work", () => {}, true))).toEqual(["Sample data", "DEV"]);
});

test("Settings marks the default corner of the build", () => {
  const settings = (dev: boolean) => draw([BUSY], false, false, "settings", () => {}, dev);
  expect(settings(false)).toContain("Position<small>Bottom right</small>");
  expect(settings(true)).toContain("Position<small>Bottom left</small>");
});

/** The panel on another page than the work view. */
const page = (view: View, repos: Parameters<typeof draw>[0] = [BUSY]) => draw(repos, false, false, view);
const root = (html: string) => html.slice(0, html.indexOf(">"));

test("the panel is the same on every page: none asks for another height than its content", () => {
  for (const view of ["settings", "repos", "feedback", { project: "o/busy" }] as const) {
    expect(root(page(view))).toBe(root(page("work")));
  }
});

test("the header of Settings has Back, its title and the pin", () => {
  const top = header(page("settings"));
  expect(top).toContain("<h1>Settings</h1>");
  expect([...top.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(([, label]) => label)).toEqual([
    "Back",
    "Keep open",
  ]);
});

test("Settings lists what concerns the whole dock, the version last, and no sample data", () => {
  const html = body(page("settings"));
  const rows = [
    "Position",
    autostartLabel(systemName(navigator.userAgent)),
    "Notifications",
    "Followed repos",
    "Send feedback",
    "Version 1.0.0",
  ];
  const places = rows.map((row) => html.indexOf(row));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(html).not.toMatch(/sample|pretend/i);
  expect(count(html, 'role="switch"')).toBe(2);
});

test("feedback opens from the settings alone, and its Back returns there", () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  for (const view of ["work", "repos", { project: "o/busy" }] as const) {
    expect(page(view)).not.toMatch(/feedback/i);
  }
  const setView = vi.fn();
  const place = document.createElement("div");
  const root = createRoot(place);
  const show = (view: View) => act(() => root.render(panel([BUSY], false, false, view, setView)));
  show("settings");
  const row = [...place.querySelectorAll<HTMLElement>(".setting-link")].at(-1);
  expect(row?.textContent).toBe("Send feedback");
  act(() => row?.click());
  expect(setView).toHaveBeenCalledExactlyOnceWith("feedback");

  show("feedback");
  expect(place.querySelector("h1")?.textContent).toBe("Feedback");
  expect(place.querySelector("textarea")).not.toBeNull();
  act(() => place.querySelector<HTMLElement>('[aria-label="Back"]')?.click());
  expect(setView).toHaveBeenLastCalledWith("settings");
  act(() => root.unmount());
});
