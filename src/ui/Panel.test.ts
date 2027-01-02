// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { systemName } from "../domain/feedback";
import { ago, check, issue, NOW, pull, queuedRun, repo, run } from "../domain/fixtures";
import { buildProject } from "../domain/stage";
import { tally } from "../domain/tally";
import { DEFAULTS } from "../state/settings";
import type { Updater } from "../state/useUpdater";
import { Panel, type View } from "./Panel";
import { AsleepIcon, DoneIcon, QueuedIcon, ReviewIcon, WorkingIcon } from "./StatusIcons";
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
    dock: { projects, repos: [], syncedAt: NOW, error: null, viewer: null, sample, refresh: () => {} },
    marks: tally(projects ?? [], NOW),
    open: true,
    now: NOW,
    dev,
    settings: { ...DEFAULTS, pinned, colors: { "o/sample-portfolio": "teal" } },
    grokBuild: { hasKey: false, problem: null, save: async () => null },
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
/** The two pages of BUSY. */
const PAGES = [
  { project: "o/busy", page: "runs" },
  { project: "o/busy", page: "settings" },
] as const;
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
  const icons = [WorkingIcon, ReviewIcon, DoneIcon];
  const places = icons.map((icon) => top.indexOf(svg(icon)));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  // The blocked task counts with the others being coded: nothing sets it apart up there.
  expect(top.match(/(?<=<span aria-hidden="true">)\d+/g)).toEqual(["3", "1", "1"]);
  expect(top).toContain('title="3 tasks being coded"');
  expect(top).toContain('title="1 task in review"');
  expect(top).not.toContain("asleep");
  expect(seen(html)).toEqual(["3", "1", "1"]);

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
  expect(html).toContain('class="counter" aria-expanded="true">3 asleep');
  const rows = html.split('class="asleep-row"').slice(1);
  expect(rows).toHaveLength(3);
  rows.forEach((row, i) => {
    const name = ASLEEP[i]?.repo.slice(2);
    // The band of a busy project, which has the color of the project.
    expect(row).toMatch(/^[^>]*><div class="project-band"><button/);
    const parts = [`title="${name}"`, `>${name}<`, `"Customize ${name}"`];
    const places = parts.map((part) => row.indexOf(part));
    expect(places.every((p) => p > 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(row).not.toContain(svg(AsleepIcon, 14));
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
  expect(cards.map((card) => card.querySelector(".done-today")?.getAttribute("title"))).toEqual([
    "3h ago",
    "2d ago",
    "No agent runs yet",
    "12m ago",
  ]);
  expect(cards[0]?.querySelector(".done-today")?.textContent).toBe("3h ago");
  expect(cards[2]?.querySelector(".done-today .sr-only")?.textContent).toBe("No agent runs yet");
  expect(html).not.toContain("done today");
  for (const card of cards) {
    // The band is the whole card: nothing under it.
    expect([...card.children].map((part) => part.className)).toEqual(["project-band"]);
    // The crayon is right after the name, and the time is at the end, with nothing to open.
    const parts = [...(card.firstElementChild?.children ?? [])];
    expect(parts.map((part) => part.className)).toEqual(["project-name", "crayon", "done-today"]);
    expect(card.querySelector("button .done-today, .done-today button")).toBeNull();
  }
  expect(
    page.querySelector(".asleep-row .drawer, .asleep-row .counter, .item, .asleep-row [aria-expanded]"),
  ).toBeNull();
});

test("a refresh keeps the grid collapsed but shows a newly active project outside it", () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const place = document.createElement("div");
  const root = createRoot(place);
  act(() => root.render(panel([{ repo: BUSY.repo }, ...ASLEEP])));
  const toggle = place.querySelector<HTMLButtonElement>(".asleep .counter");
  const drawer = place.querySelector(".asleep .drawer");
  act(() => toggle?.click());
  expect(toggle?.getAttribute("aria-expanded")).toBe("false");
  expect(drawer?.hasAttribute("inert")).toBe(true);
  act(() => root.render(panel([BUSY, ...ASLEEP])));
  expect(place.querySelector(".project .project-name")?.textContent).toBe("busy");
  expect(place.querySelector(".asleep .counter")?.textContent).toBe("3 asleep");
  expect(place.querySelector(".asleep .drawer")?.hasAttribute("inert")).toBe(true);
  act(() => toggle?.click());
  expect(toggle?.getAttribute("aria-expanded")).toBe("true");
  expect(drawer?.hasAttribute("inert")).toBe(false);
  act(() => root.unmount());
});

test("on an asleep card, the name opens the repo and the crayon only its settings", () => {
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
  expect(setView).toHaveBeenCalledExactlyOnceWith({ project: "o/sample-portfolio", page: "settings" });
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
  for (const page of ["runs", "settings"] as const) {
    expect(names(twins, { project: "bob/App", page }).title).toBe("bob/App");
    expect(names(twins, { project: "ann/site", page }).title).toBe("site");
  }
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
const FAILED = { status: "completed", conclusion: "failure" };

/** Each line on screen: its mark, its title, where it is, and its second row. */
const lines = (html: string) => {
  const place = document.createElement("div");
  place.innerHTML = html;
  return [...place.querySelectorAll(".item:not(.item-queued)")].map((line) => {
    // The same parts, whatever the work and its state.
    expect([...line.children].map((part) => part.getAttribute("class"))).toEqual([
      expect.stringMatching(/^glyph( glyph-dim)?$/),
      "row1",
      "row2",
    ]);
    const mark = [line.getAttribute("data-stage"), line.querySelector(".glyph-dim") && "dimmed"];
    const words = [".item-title", ".item-right", ".row2"].map(
      (part) => line.querySelector(part)?.textContent,
    );
    return [mark.filter(Boolean).join(", "), ...words];
  });
};

test("every line has the same two rows, moving, stuck or finished", () => {
  const sarah = { __typename: "User", login: "sarahc", name: "Sarah Chen" };
  const comments = {
    nodes: [
      { author: { login: "claude" }, body: "- [x] Read\n- [ ] Build the contact form", createdAt: ago(5) },
    ],
  };
  const by = { triggering_actor: { login: "sarahc", type: "User" } };
  const html = draw([
    {
      openIssues: [
        issue(1, ["in-progress"], { comments }),
        issue(2, ["in-progress"]),
        issue(3, ["in-progress"], { updatedAt: ago(130) }),
        issue(4, ["in-progress"]),
        issue(5, ["blocked"]),
      ],
      runs: [run(1, "Issue 1", by), run(2, "Issue 2", { ...FAILED, ...by }), queuedRun(4, "Issue 4", 3, by)],
      openPulls: [
        pull(6, [check("ci", null)], { author: sarah }),
        pull(7, [], { headRefName: "copilot/x", author: sarah, mergeable: "CONFLICTING" }),
        pull(8, [], { headRefName: "devin/x", isDraft: true, createdAt: ago(6 * 24 * 60) }),
      ],
      closedPulls: [pull(9, [], { author: sarah, state: "MERGED", mergedAt: ago(4) })],
    },
  ]);
  const found = lines(html);
  expect(found).toHaveLength(9);
  expect(found).toEqual(
    expect.arrayContaining([
      ["coding", "Issue 1", "#1", "Sarah · Claude Code · Build the contact form"],
      ["coding, dimmed", "Issue 2", "#2", "Sarah · Claude Code · run failed"],
      ["coding, dimmed", "Issue 3", "#3", "no progress for 2h"],
      ["coding, dimmed", "Issue 4", "#4", "Sarah · Claude Code · waiting for runner"],
      ["coding, dimmed", "Issue 5", "#5", "blocked"],
      ["review", "PR 6", "PR #6", "Sarah · checks running"],
      ["review, dimmed", "PR 7", "PR #7", "Sarah · Copilot · merge conflict"],
      ["review, dimmed", "PR 8", "PR #8", "Devin · draft for 6 days"],
      ["merged", "PR 9", "PR #9", "Sarah · merged 4m ago"],
    ]),
  );
});

test("the model is in the tooltip of its line, and nowhere on it", () => {
  const html = draw([running(1)]);
  expect(html).toContain('title="Issue 1\nClaude Code · coding\nOpus 5.6 · xhigh"');
  expect(body(html).replace(/title="[^"]*"/g, "")).not.toMatch(/Opus|xhigh/);
});

test("nothing on screen asks for something: no red, no bubble, no track, no action, no tab", () => {
  const html = draw([
    { openIssues: [issue(1, ["blocked"]), issue(2, ["in-progress"])], runs: [run(2, "Issue 2", FAILED)] },
    { openPulls: [pull(3, [check("ci", "FAILURE")])] },
  ]);
  expect(html).not.toMatch(/needs? you|waiting for you|#F87171|status-pulse|glyph-cut|class="track"/i);
  expect(html).not.toMatch(/role="tab|class="button"/);
});

test("the bots and the merge queue leave no trace, not even a count", () => {
  const dependabot = { __typename: "Bot", login: "dependabot" };
  const noise = {
    openPulls: [
      pull(7, [check("ci", "FAILURE")], { title: "Bump vite", author: dependabot }),
      pull(8, [], { title: "Queue", headRefName: "gh-readonly-queue/main/pr-3-3f2a" }),
    ],
  };
  const quiet = draw([noise]);
  expect(body(quiet)).toContain('class="asleep-row"');
  expect(body(quiet)).toContain("No agent runs yet");
  // Next to real work, the block is the same as without them.
  const mine = pull(3);
  expect(draw([{ openPulls: [mine, ...noise.openPulls] }])).toBe(draw([{ openPulls: [mine] }]));
  expect(quiet.replace(/<[^>]+>/g, " ")).not.toMatch(/bump|queue|hidden|dependabot/i);
});

test("many tasks at once, in one repo or several, all keep their line", () => {
  for (const [repos, total] of [
    [[running(1, 2, 3, 4, 5)], 5],
    [[1, 2, 3, 4, 5].map((n) => running(n)), 5],
  ] as const) {
    const drawn = lines(draw([...repos]));
    expect(drawn).toHaveLength(total);
    for (const [, , ref, work] of drawn) {
      expect(ref).toMatch(/^#\d$/);
      expect(work).toBe("Claude Code · coding");
    }
  }
});

describe("the page of a project", () => {
  const data = { ...BUSY, pushedAt: ago(11) };
  const show = (more: Parameters<typeof repo>[0] = data) => {
    const place = document.createElement("div");
    place.innerHTML = draw([more, ...ASLEEP], false, false, PAGES[0]);
    return place;
  };
  const texts = (place: Element, selector: string) =>
    [...place.querySelectorAll(selector)].map((e) => e.textContent);

  test("has its active runs and its last push under the header, then the lines of the list", () => {
    const place = show();
    expect(texts(place, ".repo-meta-line")).toEqual(["3 active runspushed 11m ago"]);
    expect(texts(place, ".repo-meta-line span")).toEqual(["pushed 11m ago"]);
    expect([...(place.querySelector(".scroll")?.children ?? [])].map((part) => part.className)).toEqual([
      "repo-meta-line",
      "project",
    ]);
    // Its name is in the header: no band, and nothing of the other projects.
    expect(place.querySelector(".project-band, .asleep")).toBeNull();
    expect(lines(place.innerHTML)).toEqual(lines(draw([data])));
  });

  test("has Back, the name, the badge of the dev build and the pin in its header", () => {
    const top = header(draw([data], false, false, PAGES[0], () => {}, true));
    expect(top.match(/aria-label="[^"]+"|<h1>|DEV/g)?.slice(1)).toEqual([
      'aria-label="Back"',
      "<h1>",
      "DEV",
      'aria-label="Keep open"',
    ]);
  });

  test("says so when nothing is active, and draws no empty block", () => {
    const quiet = show({ repo: "o/busy" });
    expect(texts(quiet, ".repo-meta-line")).toEqual(["No active runs"]);
    expect(quiet.querySelector(".project")).toBeNull();
    // A queue alone is not a run.
    const queue = show({ repo: "o/busy", openIssues: [issue(1, ["ready"])] });
    expect(texts(queue, ".repo-meta-line")).toEqual(["No active runs"]);
    expect(texts(queue, ".counter")).toEqual(["1 task in queue"]);
  });

  test("opens from the band, its name opens GitHub, and Back returns to the list", () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const setView = vi.fn();
    const place = document.createElement("div");
    const root = createRoot(place);
    const click = (selector: string) => act(() => place.querySelector<HTMLElement>(selector)?.click());
    act(() => root.render(panel([data], false, false, "work", setView)));
    click(".band-open");
    expect(setView).toHaveBeenLastCalledWith(PAGES[0]);
    click(".crayon");
    expect(setView).toHaveBeenLastCalledWith(PAGES[1]);
    expect(open).not.toHaveBeenCalled();

    act(() => root.render(panel([data], false, false, PAGES[0], setView)));
    click("h1 button");
    expect(open).toHaveBeenCalledExactlyOnceWith("https://github.com/o/app", "_blank", expect.anything());
    click('[aria-label="Back"]');
    expect(setView).toHaveBeenLastCalledWith("work");

    // The settings of the project have its name too, and only change what is on this computer.
    act(() => root.render(panel([data], false, false, PAGES[1], setView)));
    expect(place.querySelector("h1")?.textContent).toBe("busy");
    expect(place.querySelector(".swatches")).not.toBeNull();
    expect(place.querySelector("h1 button, .repo-meta-line, .item")).toBeNull();
    act(() => root.unmount());
    open.mockRestore();
  });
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
  const views = ["work", "settings", "repos", "feedback", ...PAGES] as const;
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
  for (const view of ["settings", "repos", "feedback", ...PAGES] as const) {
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
  for (const view of ["work", "repos", ...PAGES] as const) {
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

test("the project pencil lets the user change only this project's comparison branch", () => {
  const view = panel([{ repo: "o/app", defaultBranch: "main" }], false, false, {
    project: "o/app",
    page: "settings",
  });
  const update = vi.fn();
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      createElement(Panel, {
        ...view.props,
        settings: { ...DEFAULTS, targets: { "o/other": "release" } },
        update,
      }),
    ),
  );
  const input = host.querySelector<HTMLInputElement>(".target-branch");
  if (!input) throw new Error("Missing target branch");
  expect(input.value).toBe("main");
  act(() => {
    input.focus();
    input.value = "debug";
    input.blur();
  });
  expect(update).toHaveBeenCalledWith({ targets: { "o/other": "release", "o/app": "debug" } });
  act(() => root.unmount());
  host.remove();
});
