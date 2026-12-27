/** The four corners the settings offer, always 12 px inside the work area of the screen, in the order they are drawn.
    Rust turns them into pixels, in `dock.rs`. */
export const PLACES = {
  "top-left": { anchor: "top", align: "left" },
  "top-right": { anchor: "top", align: "right" },
  "bottom-left": { anchor: "bottom", align: "left" },
  "bottom-right": { anchor: "bottom", align: "right" },
} as const;

export type PlaceName = keyof typeof PLACES;
export type Position = (typeof PLACES)[PlaceName];

/** Where the bar is until a corner is chosen. The dev build takes the other side, so that it does not cover the stable
    app when both run. `home_for` in `dock.rs` does the same. */
export const homePlace = (dev: boolean): PlaceName => (dev ? "bottom-left" : "bottom-right");

/** Null is the default place of the build. */
export const placeName = (position: Position | null, dev: boolean): PlaceName =>
  position ? `${position.anchor}-${position.align}` : homePlace(dev);

/** The corner an arrow key leads to: the one on that side, or the same one when there is nothing further. Null for any
    other key. */
export function cornerToward(key: string, from: PlaceName): PlaceName | null {
  const { anchor, align } = PLACES[from];
  switch (key) {
    case "ArrowUp":
      return `top-${align}`;
    case "ArrowDown":
      return `bottom-${align}`;
    case "ArrowLeft":
      return `${anchor}-left`;
    case "ArrowRight":
      return `${anchor}-right`;
    default:
      return null;
  }
}

const isFraction = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

/** The corner nearest to what was saved, or the bottom right when it makes no sense, in both builds. When the bar could
    be dragged, a side could also be `free`, at a fraction of the work area. The center of the top edge was a place too,
    and now gives way to the bottom right. `preset` in `dock.rs` does the same. */
function nearest(saved: Partial<Record<"anchor" | "align" | "x" | "y", unknown>>): PlaceName {
  const { anchor, align, x, y } = saved;
  // Only a free side needs its fraction, but a wrong one never makes sense.
  if ((x !== undefined && !isFraction(x)) || (y !== undefined && !isFraction(y))) return "bottom-right";

  const free = align === "free" && x !== undefined;
  if (anchor === "top" || (anchor === "free" && y !== undefined && y < 0.5)) {
    if (align === "left" || (free && x < 0.25)) return "top-left";
    if (align === "right" || (free && x > 0.75)) return "top-right";
  } else if (anchor === "bottom" || (anchor === "free" && y !== undefined)) {
    if (align === "left" || (free && x < 0.5)) return "bottom-left";
  }
  return "bottom-right";
}

/** Never fails. Null, the default, when nothing was saved. */
export const parsePosition = (saved: unknown): Position | null =>
  typeof saved === "object" && saved !== null ? PLACES[nearest(saved)] : null;
