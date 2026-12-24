import { type RefObject, useEffect, useState } from "react";
import type { Position } from "../domain/position";
import { inApp, onAppEvent } from "../platform";

interface Placement {
  /** The panel grows upward from the bar. */
  up: boolean;
  /** Where the bar is along the panel: 0 at its left edge, 0.5 at its center, 1 at its right edge. */
  pivot: number;
  /** Hidden while the bar changes place inside its window, which would show it at the wrong place for a frame. */
  shown: boolean;
}

/** In a browser there is no screen to be placed on: the dock only opens in the right direction. */
export function previewPlacement(position: Position | null): Placement {
  const pivots = { left: 0, center: 0.5, right: 1, free: 1 };
  return { up: position?.anchor !== "top", pivot: pivots[position?.align ?? "right"], shown: true };
}

/** Reads a CSS time. The build shortens "260ms" to ".26s", even in a custom property. */
export function milliseconds(time: string) {
  const value = Number.parseFloat(time);
  return time.trim().endsWith("ms") ? value : value * 1000;
}

/** A free bar keeps its center, so the window moves when its width changes. The bar glides there instead of jumping. */
function glide(surface: HTMLElement, x: number, y: number) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const style = getComputedStyle(surface);
  surface.animate(
    { translate: [`${-x}px ${-y}px`, "0px 0px"] },
    {
      duration: milliseconds(style.getPropertyValue("--close")),
      easing: style.getPropertyValue("--glide"),
    },
  );
}

/** Where the dock is in its window. Only Rust knows, because it depends on the screen. */
export function usePlacement(position: Position | null, surface: RefObject<HTMLElement | null>) {
  const [placement, setPlacement] = useState<Placement>({ up: true, pivot: 1, shown: false });
  useEffect(
    () =>
      onAppEvent<Placement & { shift: [number, number] }>("dock:placed", ({ up, pivot, shown, shift }) => {
        // Rust repeats it with every check of the screen.
        setPlacement((old) =>
          old.up === up && old.pivot === pivot && old.shown === shown ? old : { up, pivot, shown },
        );
        const [x, y] = shift;
        if (surface.current && (x !== 0 || y !== 0)) glide(surface.current, x, y);
      }),
    [surface],
  );
  return inApp ? placement : previewPlacement(position);
}
