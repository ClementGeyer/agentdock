import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { NOW, repo } from "../domain/fixtures";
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

test("a live agent is the same two rows as any other, and says that nothing is pushed yet", () => {
  const html = draw({});
  expect(html).toContain("You · Claude Code · working · not pushed yet");
  expect(html).toContain('<span class="item-right">main</span>');
  expect(html).not.toContain("glyph-dim");
});

test("one that does not work is dimmed, with the reason in words", () => {
  const idle = draw({ busy: false });
  expect(idle).toContain("idle · not pushed yet");
  expect(idle).toContain("glyph-dim");
  const stale = draw({ lastActivityAt: NOW - 11 * 60_000 });
  expect(stale).toContain("no recent activity · not pushed yet");
  expect(stale).toContain("glyph-dim");
});

test("a cloud agent whose branch is on GitHub does not say that it is not pushed", () => {
  const html = draw({ source: "grok-build", pushed: true });
  expect(html).toContain("You · Grok Build · working</span>");
  expect(html).not.toContain("not pushed");
});
