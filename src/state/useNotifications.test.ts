import { expect, test } from "vitest";
import type { Item } from "../domain/model";
import { describe as messages } from "./useNotifications";

const item = (more: Partial<Item>) =>
  ({ title: "Contact page", repo: "o/site", detail: null, ...more }) as Item;

test("a notification says what happened and where", () => {
  expect(messages([item({ stage: "attention", status: "Blocked", detail: "Which provider?" })])).toEqual([
    { title: "Blocked: Contact page", body: "site · Which provider?" },
  ]);
});

test("many updates at once become one", () => {
  const blocked = item({ stage: "attention", status: "Blocked" });
  const merged = item({ stage: "merged", status: "Merged" });
  expect(messages([blocked, merged, merged, merged])).toEqual([
    { title: "4 updates", body: "1 need you, 3 merged" },
  ]);
});
