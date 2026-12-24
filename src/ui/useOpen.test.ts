import { expect, test } from "vitest";
import { AWAY, delay, follow, wantsOpen } from "./useOpen";

type Event = Parameters<typeof follow>[1];
const after = (...events: Event[]) => events.reduce(follow, AWAY);

test("opens while the pointer is on the bar", () => {
  expect(wantsOpen(AWAY)).toBe(false);
  expect(wantsOpen(after("enter"))).toBe(true);
  expect(wantsOpen(after("enter", "leave"))).toBe(false);
});

test("stays closed while the bar is dragged, and after it until the pointer leaves", () => {
  expect(wantsOpen(after("enter", "press"))).toBe(false);
  expect(wantsOpen(after("enter", "press", "drag"))).toBe(false);
  const dropped = after("enter", "press", "drag", "release");
  expect(wantsOpen(dropped)).toBe(false);
  expect(wantsOpen(follow(dropped, "enter"))).toBe(false);
  expect(wantsOpen(follow(follow(dropped, "leave"), "enter"))).toBe(true);
});

test("a press that did not move is not a drag", () => {
  expect(wantsOpen(after("enter", "press", "release"))).toBe(true);
});

test("a press whose end was lost does not keep the dock closed", () => {
  expect(wantsOpen(after("enter", "press", "leave", "enter"))).toBe(true);
});

test("a locked bar opens at once, an unlocked one leaves the time to press it", () => {
  expect(delay(true, false, true)).toBe(60);
  expect(delay(true, false, false)).toBe(300);
  expect(delay(false, false, true)).toBe(220);
  expect(delay(false, false, false)).toBe(220);
  expect(delay(true, true, false)).toBe(0);
});
