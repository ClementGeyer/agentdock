import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ago, check, issue, NOW, pull, repo, run } from "../domain/fixtures";
import { buildProject } from "../domain/stage";
import { tally } from "../domain/tally";
import { DEFAULTS } from "../state/settings";
import type { Updater } from "../state/useUpdater";
import { Panel, type View } from "./Panel";
import { AsleepIcon, DoneIcon, NeedsInputIcon, QueuedIcon, ReviewIcon, WorkingIcon } from "./StatusIcons";

const updater: Updater = { version: "1.0.0", state: { step: "off" }, check: () => {}, install: () => {} };

const draw = (
  repos: Parameters<typeof repo>[0][] | null,
  sample = false,
  pinned = false,
  view: View = "work",
) => {
  const projects = repos?.map((r) => buildProject(repo(r), NOW)) ?? null;
  return renderToStaticMarkup(
    createElement(Panel, {
      ref: null,
      dock: { projects, repos: [], syncedAt: NOW, error: null, sample, refresh: () => {} },
      marks: tally(projects ?? [], NOW),
      open: true,
      now: NOW,
      settings: { ...DEFAULTS, pinned, colors: { "o/sample-portfolio": "teal" } },
      updater,
      update: () => {},
      view,
      setView: () => {},
    }),
  );
};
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

test("asleep projects take one row each, under the busy ones", () => {
  const html = body(draw([BUSY, ...ASLEEP]));
  expect(html.indexOf('class="project"')).toBeLessThan(html.indexOf('class="asleep"'));
  expect(html).toContain("<h2>3 asleep</h2>");
  const rows = html.split('class="asleep-row"').slice(1);
  expect(rows).toHaveLength(3);
  rows.forEach((row, i) => {
    const name = ASLEEP[i]?.repo.slice(2);
    const parts = [svg(AsleepIcon, 14), "asleep-dot", `>${name}</button>`, ">Asleep<", `"Customize ${name}"`];
    const places = parts.map((part) => row.indexOf(part));
    expect(places.every((p) => p > 0)).toBe(true);
    expect(places).toEqual([...places].sort((a, b) => a - b));
  });
  expect(html).toContain('class="asleep-row" data-color="teal"');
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
    expect(status).not.toMatch(/item-agent|Claude|Opus/);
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

test("one-row lines and tasks that need Clément only name the AI, on the title row", () => {
  const blocked = {
    ...running(5),
    openIssues: [issue(5, ["blocked"])],
    runs: [run(5, "Issue 5", { status: "completed", conclusion: "success" })],
  };
  const crowd = draw([running(1, 2, 3, 4)]);
  expect(count(crowd, 'data-compact="true"')).toBe(4);
  for (const html of [draw([blocked]), crowd, draw([running(1, 2, 3, 4), blocked])]) {
    expect(html).not.toMatch(/item-model|data-under/);
    for (const line of lines(html)) {
      const title = line.slice(line.indexOf('class="item-title"'), line.indexOf('class="item-time"'));
      expect(title).toContain('class="item-agent">Claude</span>');
      expect(count(line, "item-agent")).toBe(1);
    }
  }
  expect(lines(draw([blocked]))[0]).toContain('data-stage="attention"');
});

test("nobody is asleep before the first answer, or without a project", () => {
  expect(draw(null)).not.toMatch(/asleep/i);
  expect(draw([])).not.toMatch(/asleep/i);
  expect(draw([BUSY])).not.toMatch(/asleep/i);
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

/** The panel on another page than the work view. */
const page = (view: View, repos: Parameters<typeof draw>[0] = [BUSY]) => draw(repos, false, false, view);
const root = (html: string) => html.slice(0, html.indexOf(">"));

test("the panel keeps its height on Settings and Followed repos, and its own on the other pages", () => {
  expect(root(page("settings"))).toContain('data-locked="true"');
  expect(root(page("repos"))).toContain('data-locked="true"');
  expect(root(page("work"))).not.toContain("data-locked");
  expect(root(page({ project: "o/busy" }))).not.toContain("data-locked");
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
  const rows = ["Position", "Start with Windows", "Notifications", "Followed repos", "Version 1.0.0"];
  const places = rows.map((row) => html.indexOf(row));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(html).not.toMatch(/sample|pretend/i);
  expect(count(html, 'role="switch"')).toBe(2);
});
