import { expect, test } from "vitest";
import {
  type Category,
  feedbackIssue,
  feedbackLink,
  MAX_MESSAGE,
  readyMessage,
  systemName,
} from "./feedback";

/** The form always sends a ready message. */
const feedback = (typed: string, category: Category = "Bug") => ({
  category,
  message: readyMessage(typed) ?? "",
  version: "1.2.3",
  os: "windows",
});
const title = (typed: string) => feedbackIssue(feedback(typed)).title;
/** What GitHub reads in the link. */
const opened = (typed: string, category?: Category) => {
  const { url, cut } = feedbackLink(feedback(typed, category));
  const { origin, pathname, searchParams } = new URL(url);
  expect([...searchParams.keys()]).toEqual(["title", "body"]);
  expect(`${origin}${pathname}`).toBe("https://github.com/ClementGeyer/agentdock/issues/new");
  return { url, cut, title: searchParams.get("title"), body: searchParams.get("body") ?? "" };
};

test("a message is ready with 1 to 4000 characters, without the spaces around it", () => {
  for (const nothing of ["", " ", "\n\t \r\n", "\u00a0"]) expect(readyMessage(nothing)).toBeNull();
  expect(readyMessage("  Hello \n")).toBe("Hello");
  expect(readyMessage("a".repeat(MAX_MESSAGE))).toHaveLength(4000);
  expect(readyMessage("a".repeat(MAX_MESSAGE + 1))).toBeNull();
  expect(readyMessage(` ${"a".repeat(MAX_MESSAGE)} `)).toHaveLength(4000);
});

// The same table as in `feedback.rs`.
test.each([
  ["The bar is gone", "[Bug] The bar is gone"],
  ["\n  \n  Second line \nThird", "[Bug] Second line"],
  ["One\r\nTwo", "[Bug] One"],
  ["One\rTwo", "[Bug] One"],
  ["a\t b \u00a0\u2003 c", "[Bug] a b c"],
  ["a\u0000b\u001b[31m\u007f\u009fc", "[Bug] ab[31mc"],
  ["a \u0007 b", "[Bug] a b"],
  // Nothing to read on the first line, then nowhere.
  ["\u0007\u0008\nReal words", "[Bug] Real words"],
  ["\u0007\u0008", "[Bug] Bug"],
  // Nothing here is for a shell.
  ['"; rm -rf ~ & $(whoami) `x`', '[Bug] "; rm -rf ~ & $(whoami) `x`'],
  ["--label bug", "[Bug] --label bug"],
])("the title of %j is %j", (message, expected) => {
  expect(title(message)).toBe(expected);
});

test("a long title is cut between two characters", () => {
  for (const letter of ["a", "é", "🙂"]) {
    expect(title(letter.repeat(72))).toBe(`[Bug] ${letter.repeat(72)}`);
    expect(title(letter.repeat(73))).toBe(`[Bug] ${letter.repeat(71)}…`);
  }
  expect(title(`${"a".repeat(70)} ${"b".repeat(9)}`)).toBe(`[Bug] ${"a".repeat(70)}…`);
});

test("the body is the message, then the version and the system", () => {
  expect(feedbackIssue(feedback("  One\n\n<b>Two</b>  \n", "Feature"))).toEqual({
    title: "[Feature] One",
    body: "One\n\n<b>Two</b>\n\nAgentDock v1.2.3 · windows",
  });
});

test("the link carries every character to GitHub as it was typed", () => {
  const typed = 'Été & #42 = 100% + ça?\nNext line: 🙂 日本 "quoted" /path\\';
  const { url, cut, title, body } = opened(typed, "Feature");
  expect(cut).toBe(false);
  expect(title).toBe("[Feature] Été & #42 = 100% + ça?");
  expect(body).toBe(`${typed}\n\nAgentDock v1.2.3 · windows`);
  expect(url).toContain("?title=%5BFeature%5D%20%C3%89t%C3%A9%20%26%20%2342%20%3D%20100%25%20%2B%20");
  expect(url).toContain("%3F%0ANext%20line%3A%20%F0%9F%99%82%20");
  // Exactly two parameters, and nothing after a #.
  expect(url).not.toMatch(/[#\s]/);
  expect(url.split("&")).toHaveLength(2);
});

test("a message too long for a link keeps its title, its start and its footer", () => {
  expect(opened("a".repeat(1500)).cut).toBe(false);
  for (const letter of ["a", "é", "🙂", "a b\n"]) {
    const typed = letter.repeat(MAX_MESSAGE / letter.length);
    const { url, cut, title, body } = opened(typed);
    expect(cut).toBe(true);
    // Windows opens nothing longer than about 2080 characters.
    expect(url.length).toBeLessThanOrEqual(2000);
    expect(url.length).toBeGreaterThan(1970);
    expect(title).toBe(feedbackIssue(feedback(typed)).title);
    const [, start = ""] = /^(.+)…\n\nAgentDock v1\.2\.3 · windows$/s.exec(body) ?? [];
    expect(start.length).toBeGreaterThan(100);
    // No emoji is cut in two.
    expect(typed.startsWith(start)).toBe(true);
    expect(start).not.toMatch(/\p{Cs}/u);
  }
});

test("half an emoji does not break the link", () => {
  expect(opened("Broken \ud83d here").body).toContain("Broken \ufffd here");
});

test("the system has the name Rust gives it", () => {
  const agent = (system: string) => `Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko)`;
  expect(systemName(agent("Windows NT 10.0; Win64; x64"))).toBe("windows");
  expect(systemName(agent("Macintosh; Intel Mac OS X 10_15_7"))).toBe("macos");
  expect(systemName(agent("X11; Linux x86_64"))).toBe("linux");
  expect(systemName("")).toBe("unknown");
});
