/** Where the closed bar is parked in the work area of its screen. Rust turns it into pixels, in `dock.rs`. */
export interface Position {
  anchor: "top" | "bottom" | "free";
  align: "left" | "center" | "right" | "free";
  /** A fraction of the width: the left edge of the bar, its right edge, or its center when centered or free. Only read
      when free: a snapped side is always 12 px from its edge. */
  x: number;
  /** The center of the bar as a fraction of the height. Only read when the anchor is free. */
  y: number;
  /** A locked bar cannot be dragged. */
  locked: boolean;
}

type Place = Omit<Position, "locked">;

/** The places the settings offer. The first one is the default. */
export const PLACES = {
  "bottom-right": { anchor: "bottom", align: "right", x: 1, y: 1 },
  "top-center": { anchor: "top", align: "center", x: 0.5, y: 0 },
} satisfies Record<string, Place>;

export type PlaceName = keyof typeof PLACES;

/** Null is the default place, unlocked. */
export const isLocked = (position: Position | null) => position?.locked ?? false;

/** Moves the bar without touching its lock. */
export const moveTo = (position: Position | null, place: Place): Position => ({
  ...place,
  locked: isLocked(position),
});

/** Locks or unlocks the bar without moving it. */
export const lock = (position: Position | null, locked: boolean): Position => ({
  ...(position ?? PLACES["bottom-right"]),
  locked,
});

/** The offered place where the bar is, or null when it was dragged elsewhere. */
export function placeName(position: Position | null): PlaceName | null {
  const { anchor, align } = position ?? PLACES["bottom-right"];
  if (anchor === "bottom" && align === "right") return "bottom-right";
  if (anchor === "top" && align === "center") return "top-center";
  return null;
}

const isFraction = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

/** What was saved, or the default place when it makes no sense. The lock is kept either way. */
export function parsePosition(saved: unknown): Position | null {
  if (typeof saved !== "object" || saved === null) return null;
  const { anchor, align, x, y, ...rest } = saved as Partial<Record<keyof Position, unknown>>;
  const locked = rest.locked === true;
  if (
    (anchor === "top" || anchor === "bottom" || anchor === "free") &&
    (align === "left" || align === "center" || align === "right" || align === "free") &&
    isFraction(x) &&
    isFraction(y)
  ) {
    return { anchor, align, x, y, locked };
  }
  return { ...PLACES["bottom-right"], locked };
}

/** How far the pointer moves, in logical pixels, before a press becomes a drag. As in `dock.rs`. */
const DRAG_FROM = 5;

export const isDrag = (dx: number, dy: number) => Math.hypot(dx, dy) >= DRAG_FROM;
