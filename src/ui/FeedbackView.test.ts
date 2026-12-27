// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { openLink, submitFeedback } from "../platform";
import { FeedbackView } from "./FeedbackView";

vi.mock("../platform", () => ({ openLink: vi.fn(), submitFeedback: vi.fn() }));

const ISSUE = "https://github.com/ClementGeyer/agentdock/issues/123";
let root: Root;
let page: HTMLElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  vi.mocked(openLink).mockReset();
  vi.mocked(submitFeedback).mockReset();
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
  act(() => root.render(createElement(FeedbackView, { version: "1.2.3" })));
});

afterEach(() => {
  act(() => root.unmount());
  page.remove();
});

function button(label: string) {
  const found = [...page.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!found) throw new Error(`No button ${label}`);
  return found;
}
const click = (label: string) => act(async () => button(label).click());
const field = () => page.querySelector("textarea") as HTMLTextAreaElement;
/** Like the browser: React only hears about a value it did not set itself. */
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const pressed = () =>
  [...page.querySelectorAll('[aria-pressed="true"]')].map((category) => category.textContent);
const problem = () => page.querySelector('[role="alert"]');
/** `gh` answers when it is told to. */
const nextSubmit = () => {
  let resolve: (url: string) => void;
  let reject: (error: unknown) => void;
  vi.mocked(submitFeedback).mockReturnValueOnce(
    new Promise((yes, no) => {
      resolve = yes;
      reject = no;
    }),
  );
  return {
    answer: (url: string) => act(async () => resolve(url)),
    fail: (error: unknown) => act(async () => reject(error)),
  };
};

test("one category is always chosen, Feedback at first", async () => {
  const group = page.querySelector('[aria-label="Category"]');
  expect([...(group?.children ?? [])].map((c) => [c.tagName, c.textContent])).toEqual([
    ["BUTTON", "Bug"],
    ["BUTTON", "Feature"],
    ["BUTTON", "Feedback"],
  ]);
  expect(pressed()).toEqual(["Feedback"]);
  for (const category of ["Bug", "Feature", "Feature", "Feedback"]) {
    await click(category);
    expect(pressed()).toEqual([category]);
  }
});

test("nothing can be sent without a message", async () => {
  expect(page.querySelector("label")?.htmlFor).toBe(field().id);
  expect(page.querySelector("label")?.textContent).toBe("Message");
  for (const nothing of ["", "   ", "\n \n"]) {
    type(nothing);
    expect(button("Submit").disabled).toBe(true);
  }
  await click("Submit");
  expect(submitFeedback).not.toHaveBeenCalled();
  type("Hello");
  expect(button("Submit").disabled).toBe(false);
});

test("a message has at most 4000 characters, and the form counts them", () => {
  expect(field().maxLength).toBe(4000);
  expect(page.textContent).toContain("0 / 4000");
  type("a".repeat(4000));
  expect(page.textContent).toContain("4000 / 4000");
  expect(button("Submit").disabled).toBe(false);
  // `maxLength` only stops the keyboard.
  type("a".repeat(4001));
  expect(button("Submit").disabled).toBe(true);
});

test("the form says where the feedback goes, right under Submit", () => {
  expect(button("Submit").nextElementSibling?.textContent).toBe(
    "Submitted via your GitHub account to ClementGeyer/agentdock",
  );
});

test("a double click sends one issue, then its link opens it", async () => {
  const { answer } = nextSubmit();
  await click("Bug");
  type("  The bar is gone\n");
  await act(async () => {
    button("Submit").click();
    page.querySelectorAll("button")[3]?.click();
  });
  expect(submitFeedback).toHaveBeenCalledExactlyOnceWith("Bug", "The bar is gone");
  expect(button("Sending…").disabled).toBe(true);
  expect(field().disabled).toBe(true);
  await click("Sending…");
  expect(submitFeedback).toHaveBeenCalledOnce();

  await answer(ISSUE);
  expect(page.querySelector('[role="status"]')?.textContent).toContain("Thank you");
  expect(page.querySelector("textarea")).toBeNull();
  await click("Open issue #123");
  expect(openLink).toHaveBeenCalledExactlyOnceWith(ISSUE);
});

test.each([
  [{ kind: "ghMissing", message: "C:\\Users\\someone" }, "GitHub CLI is not installed"],
  [{ kind: "signedOut", message: "C:\\Users\\someone" }, "GitHub CLI is signed out"],
  [{ kind: "github", message: "C:\\Users\\someone" }, "could not be sent"],
  // In a browser, or when Tauri itself refuses.
  [new Error("C:\\Users\\someone"), "could not be sent"],
  ["C:\\Users\\someone", "could not be sent"],
])("when it fails with %j, one click opens the same issue in the browser", async (error, words) => {
  const { fail } = nextSubmit();
  await click("Feature");
  type("Dark & <b>bold</b> #1\nÉté");
  await click("Submit");
  expect(problem()).toBeNull();
  await fail(error);
  expect(problem()?.textContent).toContain(words);
  expect(page.textContent).not.toContain("someone");
  // The message is still there, to try again.
  expect(field().value).toBe("Dark & <b>bold</b> #1\nÉté");
  expect(button("Submit").disabled).toBe(false);

  expect(openLink).not.toHaveBeenCalled();
  await click("Open on GitHub");
  expect(openLink).toHaveBeenCalledOnce();
  const url = vi.mocked(openLink).mock.calls[0]?.[0] ?? "";
  expect(url).toMatch(
    /^https:\/\/github\.com\/ClementGeyer\/agentdock\/issues\/new\?title=%5BFeature%5D%20Dark%20%26%20%3Cb%3Ebold%3C%2Fb%3E%20%231&body=Dark%20%26%20%3Cb%3Ebold%3C%2Fb%3E%20%231%0A%C3%89t%C3%A9%0A%0AAgentDock%20v1\.2\.3%20%C2%B7%20\w+$/,
  );
});

test("a second try hides the error, and its link follows what is typed meanwhile", async () => {
  const first = nextSubmit();
  type("One");
  await click("Submit");
  await first.fail({ kind: "github", message: "" });
  expect(problem()?.textContent).not.toContain("start of your message");

  type("");
  expect(button("Open on GitHub").disabled).toBe(true);
  type("Two ".repeat(900));
  expect(problem()?.textContent).toContain("The page opens with the start of your message");
  type("Two");
  await click("Open on GitHub");
  expect(vi.mocked(openLink).mock.calls[0]?.[0]).toContain("body=Two%0A%0AAgentDock");

  const second = nextSubmit();
  await click("Submit");
  expect(problem()).toBeNull();
  await second.answer(ISSUE);
  expect(page.textContent).toContain("Thank you");
});
