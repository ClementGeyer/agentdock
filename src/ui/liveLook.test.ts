import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { NOW, pull, repo } from "../domain/fixtures";
import { type LiveSession, withLive } from "../domain/live";
import { buildProject } from "../domain/stage";
import { ItemLine } from "./ItemLine";

const draw = (more: Partial<LiveSession>) => {
  const session: LiveSession = {
    source: "claude",
    id: "1",
    repo: "o/app",
    branch: "main",
    title: "Fix the login",
    busy: true,
    lastActivityAt: NOW,
    pushed: false,
    pullUrl: null,
    url: null,
    ...more,
  };
  const item = withLive([buildProject(repo(), NOW)], [session], "me", NOW)[0]?.items[0];
  return item ? renderToStaticMarkup(createElement(ItemLine, { item, now: NOW })) : "";
};

test("desktop sessions show a worktree comparison and no unverified push status", () => {
  const html = draw({
    model: "claude-opus-5-6",
    effort: "high",
    changes: { target: "main", additions: 148, deletions: 34, files: 17, ahead: 1, behind: 0 },
  });
  expect(html).toContain("Working · +148 −34 → main · No PR");
  expect(html).toContain('<span class="item-right">Opus 5.6 high</span>');
  expect(html).toContain("17 files · 1 ahead · 0 behind");
  expect(html).not.toContain("not pushed");
  expect(html).not.toContain("glyph-dim");
});

test("quiet sessions are dimmed and unknown counts are never zero", () => {
  const idle = draw({ busy: false });
  expect(idle).toContain("Asleep · Diff unavailable → main");
  expect(idle).toContain("glyph-dim");
  const stale = draw({ lastActivityAt: NOW - 11 * 60_000 });
  expect(stale).toContain("No recent activity");
  expect(stale).toContain("glyph-dim");
});

test("a cloud agent whose branch is on GitHub does not say that it is not pushed", () => {
  const html = draw({ source: "grok-build", pushed: true });
  expect(html).toContain("You · Grok Build · working</span>");
  expect(html).not.toContain("not pushed");
});

test("Codex shows the current model and effort even while idle", () => {
  for (const busy of [true, false]) {
    const html = draw({ source: "codex", model: "gpt-6.3-astra", effort: "medium", busy });
    expect(html).toContain('<span class="item-right">Astra 6.3 medium</span>');
    expect(html).toContain(busy ? "Working" : "Asleep");
    expect(html).not.toContain("Codex");
  }
  expect(draw({ source: "codex", model: "gpt-5.3-codex" })).toContain("gpt-5.3-codex</span>");
  expect(draw({ source: "codex" })).toContain("Model unknown");
});

test("an open PR contributes its actual title to the desktop row", () => {
  const data = repo({
    openPulls: [pull(7, [], { title: "Show model and effort", author: { login: "me", __typename: "User" } })],
  });
  const session: LiveSession = {
    source: "codex",
    id: "1",
    repo: "o/app",
    branch: "feature",
    title: "Your workflow context",
    busy: false,
    lastActivityAt: NOW,
    pushed: false,
    pullUrl: null,
    url: null,
    model: "gpt-6.3-astra",
    effort: "medium",
    changes: { target: "debug", additions: 148, deletions: 34, files: 17, ahead: 1, behind: 0 },
  };
  const items = withLive([buildProject(data, NOW)], [session], "me", NOW, { "o/app": "debug" })[0]?.items;
  expect(items).toHaveLength(1);
  const item = items?.[0];
  if (!item) throw new Error("missing session");
  const html = renderToStaticMarkup(createElement(ItemLine, { item, now: NOW }));
  expect(html).toContain("Asleep · +148 −34 → debug · Show model and effort");
  expect(html).toContain("Your workflow context");
});
