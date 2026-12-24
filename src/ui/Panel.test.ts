import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { ago, check, issue, NOW, pull, repo } from "../domain/fixtures";
import { lock } from "../domain/position";
import { buildProject } from "../domain/stage";
import { tally } from "../domain/tally";
import { DEFAULTS, type Settings } from "../state/settings";
import { Panel } from "./Panel";
import { SettingsView } from "./SettingsView";
import { AsleepIcon, DoneIcon, NeedsInputIcon, WorkingIcon } from "./StatusIcons";

const draw = (
  repos: Parameters<typeof repo>[0][] | null,
  sample = false,
  pinned = false,
  position: Settings["position"] = null,
) => {
  const projects = repos?.map((r) => buildProject(repo(r), NOW)) ?? null;
  return renderToStaticMarkup(
    createElement(Panel, {
      ref: null,
      dock: { projects, repos: [], syncedAt: NOW, error: null, sample, refresh: () => {} },
      marks: tally(projects ?? [], NOW),
      open: true,
      now: NOW,
      settings: { ...DEFAULTS, pinned, position, colors: { "o/portfolio_2026": "teal" } },
      update: () => {},
    }),
  );
};
const svg = (icon: typeof DoneIcon, size?: number) => renderToStaticMarkup(createElement(icon, { size }));
const count = (html: string, part: string) => html.split(part).length - 1;
const header = (html: string) => html.slice(0, html.indexOf("</header>"));
const body = (html: string) => html.slice(html.indexOf("</header>"));

const ASLEEP = ["portfolio_2026", "maison-verre-archive_2026", "client-intranet-and-booking_2026"].map(
  (name) => ({ repo: `o/${name}`, url: `https://github.com/o/${name}` }),
);
const BUSY = {
  repo: "o/busy",
  openIssues: [issue(1, ["in-progress"]), issue(2, ["in-progress"])],
  openPulls: [pull(9, [check("ci", null)])],
  closedIssues: [issue(3, [], { closedAt: ago(5) })],
};

test("everything asleep: the crescent, the words and the real count", () => {
  const html = draw(ASLEEP);
  expect(header(html)).toContain(svg(AsleepIcon));
  expect(header(html)).toContain("All asleep</strong><small>3 asleep</small>");
  expect(header(html)).not.toContain('class="segment"');
  expect(html).not.toMatch(/idle|nothing running/i);
});

test("busy: the icons of the bar with their counts, then the most urgent words", () => {
  const top = header(draw([BUSY, { openIssues: [issue(4, ["blocked"])] }, ...ASLEEP]));
  const places = [NeedsInputIcon, WorkingIcon, DoneIcon].map((icon) => top.indexOf(svg(icon)));
  expect(places.every((p) => p > 0)).toBe(true);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(top.match(/(?<=<span aria-hidden="true">)\d+/g)).toEqual(["1", "3", "1"]);
  expect(top).toContain('title="2 tasks being coded, 1 task in review"');
  expect(top).toMatch(/class="headline"[^>]*>1 task needs you</);
  expect(top).not.toContain("asleep");
  expect(header(draw([BUSY]))).toMatch(/class="headline"[^>]*>2 tasks being coded</);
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

test("nobody is asleep before the first answer, or without a project", () => {
  expect(draw(null)).not.toMatch(/asleep/i);
  expect(draw([])).not.toMatch(/asleep/i);
  expect(draw([BUSY])).not.toMatch(/asleep/i);
});

test("the header says when the data is a sample", () => {
  expect(count(header(draw([BUSY], true)), "Sample data")).toBe(1);
  expect(count(header(draw(ASLEEP, true)), "Sample data")).toBe(1);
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
    ["Lock position", "false", "Lock position"],
    ["Keep open", "false", "Keep open"],
    ["Settings", undefined, "Settings"],
  ]);
  expect(icons(draw(ASLEEP, false, true, lock(null, true)))).toEqual([
    ["Unlock position", "true", "Unlock position"],
    ["Keep open", "true", "Close when the pointer leaves"],
    ["Settings", undefined, "Settings"],
  ]);
});

test("the settings offer two places and the lock, and no side of the screen", () => {
  const settings = (position: Settings["position"]) => {
    const html = renderToStaticMarkup(
      createElement(SettingsView, {
        settings: { ...DEFAULTS, position },
        followed: 0,
        update: () => {},
        onRepos: () => {},
      }),
    );
    expect(html).toContain("<legend>Position</legend>");
    expect(html).not.toContain("Side of the screen");
    const places = html.matchAll(/<input type="radio"([^>]*)\/><span>([^<]+)</g);
    const locked = /Lock position.*?aria-checked="([^"]+)"/.exec(html)?.[1];
    return [...[...places].map(([, input, label]) => [label, input?.includes('checked=""')]), locked];
  };
  const free = { anchor: "free", align: "free", x: 0.4, y: 0.4, locked: true } as const;
  const top = { anchor: "top", align: "center", x: 0.5, y: 0, locked: false } as const;
  expect(settings(null)).toEqual([["Bottom right", true], ["Top center", false], "false"]);
  expect(settings(top)).toEqual([["Bottom right", false], ["Top center", true], "false"]);
  expect(settings(free)).toEqual([["Bottom right", false], ["Top center", false], "true"]);
});
