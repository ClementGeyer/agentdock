import { expect, test } from "vitest";
import { isDrag, isLocked, lock, moveTo, PLACES, type Position, parsePosition, placeName } from "./position";

const FREE: Position = { anchor: "free", align: "left", x: 0.1, y: 0.4, locked: true };

test("a press becomes a drag at 5 px, in any direction", () => {
  expect(isDrag(4.9, 0)).toBe(false);
  expect(isDrag(3, 3)).toBe(false);
  expect(isDrag(5, 0)).toBe(true);
  expect(isDrag(0, -5)).toBe(true);
  expect(isDrag(-3, 4)).toBe(true);
});

test("a saved position comes back as it was, unlocked unless it says so", () => {
  expect(parsePosition(FREE)).toEqual(FREE);
  const { locked: _locked, ...place } = FREE;
  expect(parsePosition(place)).toEqual({ ...FREE, locked: false });
  expect(parsePosition({ ...FREE, locked: "yes" })).toEqual({ ...FREE, locked: false });
  expect(parsePosition(null)).toBeNull();
  expect(parsePosition(undefined)).toBeNull();
});

test("a place that makes no sense becomes the default one, and only the lock is kept", () => {
  const wrong = [
    { x: 1.1 },
    { y: -0.1 },
    { x: Number.NaN },
    { y: "0.5" },
    { anchor: "middle" },
    { align: "up" },
  ];
  for (const change of wrong) {
    expect(parsePosition({ ...FREE, ...change })).toEqual({ ...PLACES["bottom-right"], locked: true });
  }
  expect(parsePosition({})).toEqual({ ...PLACES["bottom-right"], locked: false });
});

test("the settings know the places they offer, and no other", () => {
  expect(placeName(null)).toBe("bottom-right");
  expect(placeName(moveTo(FREE, PLACES["bottom-right"]))).toBe("bottom-right");
  expect(placeName(moveTo(null, PLACES["top-center"]))).toBe("top-center");
  expect(placeName(FREE)).toBeNull();
  expect(placeName({ ...FREE, anchor: "bottom" })).toBeNull();
});

test("moving keeps the lock, and locking keeps the place", () => {
  expect(moveTo(FREE, PLACES["top-center"]).locked).toBe(true);
  expect(moveTo(null, PLACES["top-center"]).locked).toBe(false);
  expect(lock(FREE, false)).toEqual({ ...FREE, locked: false });
  expect(lock(null, true)).toEqual({ ...PLACES["bottom-right"], locked: true });
  expect([isLocked(null), isLocked(FREE)]).toEqual([false, true]);
});
