// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GrokBuildKey } from "../state/useLive";
import { GrokBuildRow } from "./GrokBuildRow";

let root: Root;
let page: HTMLElement;
const save = vi.fn<GrokBuildKey["save"]>();

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  save.mockReset().mockResolvedValue(null);
  page = document.body.appendChild(document.createElement("div"));
  root = createRoot(page);
});
afterEach(() => {
  act(() => root.unmount());
  page.remove();
});

const show = (hasKey: boolean, problem: GrokBuildKey["problem"] = null) =>
  act(() => root.render(createElement(GrokBuildRow, { grokBuild: { hasKey, problem, save } })));
const buttons = () => [...page.querySelectorAll("button")].map((b) => b.textContent);
const click = (label: string) =>
  act(async () => [...page.querySelectorAll("button")].find((b) => b.textContent === label)?.click());
const field = () => page.querySelector("input");
const type = (text: string) =>
  act(() => {
    const input = field();
    if (!input) return;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

test("without a key it is optional, with one it can be replaced or removed", async () => {
  show(false);
  expect(page.textContent).toContain("Optional");
  expect(buttons()).toEqual(["Add key"]);
  show(true);
  expect(buttons()).toEqual(["Replace", "Remove"]);
  await click("Remove");
  expect(save).toHaveBeenLastCalledWith(null);
});

test("a key is typed hidden, saved once, then forgotten by the page", async () => {
  show(false);
  await click("Add key");
  expect(field()?.type).toBe("password");
  expect(document.activeElement).toBe(field());
  await click("Save");
  expect(save).not.toHaveBeenCalled();
  type("key_1");
  await click("Save");
  expect(save.mock.calls).toEqual([["key_1"]]);
  expect(field()).toBeNull();
  await click("Add key");
  expect(field()?.value).toBe("");
});

test("Cancel saves nothing and forgets what was typed", async () => {
  show(true);
  await click("Replace");
  type("key_1");
  await click("Cancel");
  expect(save).not.toHaveBeenCalled();
  await click("Replace");
  expect(field()?.value).toBe("");
});

test("a key that the keychain did not take stays in the field, with the reason", async () => {
  save.mockResolvedValue("keychain");
  show(false);
  await click("Add key");
  type("key_1");
  await click("Save");
  expect(page.querySelector('[role="alert"]')?.textContent).toContain("keychain");
  expect(field()?.value).toBe("key_1");
});

test("a key that Grok Build refuses says so", () => {
  show(true, "refused");
  expect(page.querySelector('[role="alert"]')?.textContent).toBe("Grok Build refused this key");
});
