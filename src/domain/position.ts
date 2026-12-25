/** The places the settings offer, in that order, always 12 px inside the work area of the screen. The first one is the
    default. Rust turns them into pixels, in `dock.rs`. */
export const PLACES = {
  "bottom-right": { anchor: "bottom", align: "right" },
  "bottom-left": { anchor: "bottom", align: "left" },
  "top-right": { anchor: "top", align: "right" },
  "top-left": { anchor: "top", align: "left" },
  "top-center": { anchor: "top", align: "center" },
} as const;

export type PlaceName = keyof typeof PLACES;
export type Position = (typeof PLACES)[PlaceName];

/** Null is the default place. */
export const placeName = (position: Position | null): PlaceName =>
  position ? (`${position.anchor}-${position.align}` as PlaceName) : "bottom-right";

const isFraction = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;

/** The place nearest to what was saved, or the default one when it makes no sense. When the bar could be dragged, a side
    could also be `free`, at a fraction of the work area. `preset` in `dock.rs` does the same. */
function nearest(saved: Partial<Record<"anchor" | "align" | "x" | "y", unknown>>): PlaceName {
  const { anchor, align, x, y } = saved;
  // Only a free side needs its fraction, but a wrong one never makes sense.
  if ((x !== undefined && !isFraction(x)) || (y !== undefined && !isFraction(y))) return "bottom-right";

  const free = align === "free" && x !== undefined;
  if (anchor === "top" || (anchor === "free" && y !== undefined && y < 0.5)) {
    if (align === "center" || (free && x >= 0.25 && x <= 0.75)) return "top-center";
    if (align === "left" || (free && x < 0.5)) return "top-left";
    if (align === "right" || free) return "top-right";
  }
  if (anchor === "bottom" || (anchor === "free" && y !== undefined)) {
    if (align === "left" || (free && x < 0.5)) return "bottom-left";
  }
  return "bottom-right";
}

/** Never fails. Null, the default, when nothing was saved. */
export const parsePosition = (saved: unknown): Position | null =>
  typeof saved === "object" && saved !== null ? PLACES[nearest(saved)] : null;
