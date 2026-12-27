import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { RepoChoice } from "../github/client";
import { DEFAULTS } from "../state/settings";
import { ReposView } from "./ReposView";

const draw = (repos: RepoChoice[], follow: Record<string, boolean> = {}) =>
  renderToStaticMarkup(
    createElement(ReposView, { settings: { ...DEFAULTS, follow }, repos, update: () => {} }),
  );

test("every repo has its owner, the followed ones first", () => {
  const repos = ["ann/app", "bob/app", "bob/site"].map((repo) => ({ repo, auto: false }));
  const rows = [...draw(repos, { "bob/app": true }).matchAll(/<label class="setting"><span>([^<]+)</g)];
  expect(rows.map(([, name]) => name)).toEqual(["bob/app", "ann/app", "bob/site"]);
});

test("the labels are optional, and any other repo can be followed", () => {
  for (const html of [draw([]), draw([{ repo: "ann/app", auto: true }])]) {
    expect(html).toContain(
      "Optional: repos with the labels ready, in-progress and blocked are followed automatically. You can follow any other repo below.",
    );
  }
});
